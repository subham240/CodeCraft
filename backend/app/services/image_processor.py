from __future__ import annotations

import base64
import hashlib
import io
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import get_settings
from app.core.logging import logger
from app.utils.secret_filter import is_supported_image_file

Image.MAX_IMAGE_PIXELS = 25_000_000

_HIGH_PRIORITY_KEYWORDS = (
    "arch",
    "architecture",
    "diagram",
    "uml",
    "erd",
    "database",
    "db",
    "schema",
    "flow",
    "flowchart",
    "sequence",
    "system",
    "pipeline",
    "workflow",
    "topology",
    "screenshot",
    "screen",
    "preview",
    "dashboard",
    "ui",
    "wireframe",
    "demo",
)

_NOISY_ASSET_KEYWORDS = (
    "favicon",
    "icon",
    "sprite",
    "emoji",
    "badge",
    "shield",
    "avatar",
    "spinner",
    "loader",
    "placeholder",
    "blank",
    "spacer",
    "pixel",
    "pattern",
    "texture",
    "watermark",
    "sponsor",
)

_NOISY_DIRS = {"favicons", "icons", "emojis", "badges", "sprites", "avatars"}


@dataclass
class PreparedImageAsset:
    rel_path: str
    category: str
    modality: str  # "image" | "text_image"
    width: int
    height: int
    resized_width: int
    resized_height: int
    size_bytes: int
    content_hash: str
    image_data_url: str
    context_text: str
    priority_score: int


def classify_image_asset(rel_path: str) -> Tuple[str, int, bool]:
    """
    Classify an image path by technical documentation priority.
    Returns `(category_label, priority_score, is_likely_noisy_icon)`.
    """
    lower = rel_path.lower().replace("\\", "/")
    parts = set(lower.split("/"))
    stem = Path(lower).stem

    has_high = any(kw in lower for kw in _HIGH_PRIORITY_KEYWORDS)
    has_noisy = bool(parts & _NOISY_DIRS) or any(kw in stem for kw in _NOISY_ASSET_KEYWORDS)

    if has_noisy and not has_high:
        return "decorative_icon", -10, True

    score = 10
    category = "technical_visual"
    if any(kw in lower for kw in ("arch", "architecture", "system", "topology", "infra")):
        category = "architecture_diagram"
        score += 50
    elif any(kw in lower for kw in ("uml", "erd", "database", "schema")):
        category = "database_diagram"
        score += 45
    elif any(kw in lower for kw in ("flow", "flowchart", "sequence", "pipeline", "workflow")):
        category = "flowchart"
        score += 42
    elif any(kw in lower for kw in ("diagram", "chart")):
        category = "technical_diagram"
        score += 38
    elif any(kw in lower for kw in ("screenshot", "screen", "dashboard", "preview", "ui", "demo")):
        category = "ui_screenshot"
        score += 30
    elif any(d in parts for d in ("docs", "doc", "diagrams", "architecture")):
        category = "documentation_image"
        score += 25

    if len(stem) <= 2:
        score -= 10
    return category, score, False


def _prepare_single_image(
    rel_path: str,
    full_path: Path,
    category: str,
    priority_score: int,
    caption_context: Optional[str],
    longest_edge: int,
) -> Optional[PreparedImageAsset]:
    settings = get_settings()
    try:
        raw_bytes = full_path.read_bytes()
    except OSError:
        return None

    max_bytes = settings.IMAGE_MAX_FILE_SIZE_MB * 1024 * 1024
    if not raw_bytes or len(raw_bytes) > max_bytes:
        return None

    content_hash = hashlib.sha256(raw_bytes).hexdigest()[:32]

    try:
        with Image.open(io.BytesIO(raw_bytes)) as probe:
            probe.verify()
            img_format = (probe.format or "").upper()
        if img_format not in ("PNG", "JPEG"):
            return None

        with Image.open(io.BytesIO(raw_bytes)) as img:
            img = ImageOps.exif_transpose(img)
            orig_w, orig_h = img.size
            if orig_w < settings.IMAGE_MIN_DIMENSION or orig_h < settings.IMAGE_MIN_DIMENSION:
                return None

            # Reject ultra-narrow banner/divider lines or 1:20 sprites
            ratio = max(orig_w, orig_h) / max(1, min(orig_w, orig_h))
            if ratio > 8.0 and priority_score < 40:
                return None

            res_w, res_h = orig_w, orig_h
            max_edge = max(orig_w, orig_h)
            target_edge = max(64, min(longest_edge, settings.IMAGE_MAX_LONGEST_EDGE))
            if max_edge > target_edge:
                scale = target_edge / float(max_edge)
                res_w = max(1, int(round(orig_w * scale)))
                res_h = max(1, int(round(orig_h * scale)))
                img = img.resize((res_w, res_h), Image.Resampling.LANCZOS)

            out_buf = io.BytesIO()
            if img_format == "JPEG":
                if img.mode not in ("RGB", "L"):
                    img = img.convert("RGB")
                img.save(out_buf, format="JPEG", quality=90, optimize=True)
                mime = "image/jpeg"
            else:
                if img.mode == "P":
                    img = img.convert("RGBA" if "transparency" in img.info else "RGB")
                elif img.mode not in ("RGB", "RGBA", "L"):
                    img = img.convert("RGBA")
                img.save(out_buf, format="PNG", optimize=True)
                mime = "image/png"

            encoded_b64 = base64.b64encode(out_buf.getvalue()).decode("ascii")
            data_url = f"data:{mime};base64,{encoded_b64}"

    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as exc:
        logger.debug(f"Skipping corrupted or invalid image '{rel_path}': {exc}")
        return None

    clean_caption = (caption_context or "").strip()
    if clean_caption:
        modality = "text_image"
        context_text = (
            f"Image File: {rel_path} | Category: {category} | Resolution: {orig_w}x{orig_h}\n"
            f"{clean_caption}"
        )
    else:
        modality = "image"
        pretty_name = Path(rel_path).stem.replace("_", " ").replace("-", " ").strip()
        context_text = (
            f"Image File: {rel_path} | Title: {pretty_name} | Category: {category} | "
            f"Resolution: {orig_w}x{orig_h}"
        )

    return PreparedImageAsset(
        rel_path=rel_path,
        category=category,
        modality=modality,
        width=orig_w,
        height=orig_h,
        resized_width=res_w,
        resized_height=res_h,
        size_bytes=len(raw_bytes),
        content_hash=content_hash,
        image_data_url=data_url,
        context_text=context_text,
        priority_score=priority_score + (15 if clean_caption else 0),
    )


def discover_and_prepare_images(
    image_candidates: List[tuple[str, Path]],
    markdown_contexts: Dict[str, str],
) -> tuple[int, List[Dict[str, Any]]]:
    """
    Validate, deduplicate, classify, resize, and build multimodal chunk records for relevant PNG/JPEG files.
    Returns `(images_discovered_count, prepared_image_chunk_dicts)`.
    """
    settings = get_settings()
    discovered = 0
    seen_hashes: set[str] = set()
    scored_candidates: List[tuple[int, str, Path, str, Optional[str]]] = []

    for rel_path, full_path in image_candidates:
        if not is_supported_image_file(full_path):
            continue
        discovered += 1
        norm_rel = rel_path.replace("\\", "/")
        category, score, is_noisy = classify_image_asset(norm_rel)
        caption = markdown_contexts.get(norm_rel)
        if is_noisy and not caption:
            continue
        scored_candidates.append((score + (15 if caption else 0), norm_rel, full_path, category, caption))

    scored_candidates.sort(key=lambda item: (-item[0], item[1]))

    prepared_chunks: List[Dict[str, Any]] = []
    for score, norm_rel, full_path, category, caption in scored_candidates:
        if len(prepared_chunks) >= settings.MAX_IMAGES_PER_REPO:
            break
        asset = _prepare_single_image(
            rel_path=norm_rel,
            full_path=full_path,
            category=category,
            priority_score=score,
            caption_context=caption,
            longest_edge=settings.IMAGE_LONGEST_EDGE,
        )
        if asset is None:
            continue
        if asset.content_hash in seen_hashes:
            continue
        seen_hashes.add(asset.content_hash)

        prepared_chunks.append(
            {
                "chunk_id": "",  # populated with repo_id prefix in repository_analyzer
                "file_path": asset.rel_path,
                "file_hash": asset.content_hash,
                "source_type": "image",
                "modality": asset.modality,
                "language": "image",
                "symbol_name": f"{Path(asset.rel_path).name} ({asset.category})",
                "parent_symbol": str(Path(asset.rel_path).parent.as_posix() or "."),
                "symbol_type": asset.category,
                "start_line": 1,
                "end_line": 1,
                "imports": [],
                "source_code": asset.context_text,
                "document": asset.context_text,
                "image_data_url": asset.image_data_url,
                "image_width": asset.width,
                "image_height": asset.height,
                "size_bytes": asset.size_bytes,
                "token_count": max(16, len(asset.context_text) // 4),
                "content_hash": asset.content_hash,
            }
        )

    return discovered, prepared_chunks
