import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { ThemeProvider } from '@/context/ThemeContext';
import { AuthProvider } from '@/context/AuthContext';
import { AnalysisCacheProvider } from '@/context/AnalysisCacheContext';
import { RepoProvider } from '@/context/RepoContext';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { GlassSidebar } from '@/components/layout/GlassSidebar';
import { GlassNavbar } from '@/components/layout/GlassNavbar';
import { computeReadableLayout } from '@/components/architecture/ArchitectureGraph';
import { ApiKeyIntegrationCard } from '@/components/settings/ApiKeyIntegrationCard';
import { ApiUsagePanel } from '@/components/settings/ApiUsagePanel';
import { ChatInput } from '@/components/chat/ChatInput';
import { CitationBadge } from '@/components/chat/CitationBadge';
import { IndexingVisualizer } from '@/components/motion';
import { ConnectRepoCard } from '@/components/repositories/ConnectRepoCard';
import { RepositoryCard } from '@/components/repositories/RepositoryCard';
import { SeverityBadge } from '@/components/ui/GlassPrimitives';
import { isImageAssetPath } from '@/components/workspace/RepoImagePreview';
import { LandingPage } from '@/pages/LandingPage';
import { LoginPage } from '@/pages/LoginPage';
import { SearchPage } from '@/pages/SearchPage';
import { SignupPage } from '@/pages/SignupPage';
import { ExecutionFlowPage } from '@/pages/ExecutionFlowPage';
import { authService, executionFlowService, explorerService, extractErrorMessage, functionService, repositoryService, searchService, settingsService, setStoredToken } from '@/services';
import type { Repository } from '@/types';

const wrap = (ui: React.ReactElement) =>
  render(
    <MotionConfig reducedMotion="always">
      <ThemeProvider>
        <AuthProvider>
          <AnalysisCacheProvider>
            <MemoryRouter>{ui}</MemoryRouter>
          </AnalysisCacheProvider>
        </AuthProvider>
      </ThemeProvider>
    </MotionConfig>
  );

describe('CodeCraft Frontend Core Components', () => {
  beforeEach(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.setAttribute('data-theme', 'dark');
    vi.restoreAllMocks();
  });

  it('toggles and persists dark/light theme in localStorage and DOM', () => {
    wrap(<ThemeToggle />);
    const btn = screen.getByRole('button', { name: /toggle theme/i });
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    fireEvent.click(btn);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem('codecraft_theme')).toBe('light');
    fireEvent.click(btn);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('validates login and signup form constraints cleanly', async () => {
    wrap(<SignupPage />);
    fireEvent.change(screen.getByPlaceholderText('Alex Rivera'), { target: { value: 'Ada Lovelace' } });
    fireEvent.change(screen.getByPlaceholderText('developer@example.com'), { target: { value: 'ada@codecraft.dev' } });
    fireEvent.change(screen.getByPlaceholderText('Minimum 8 characters'), { target: { value: 'short' } });
    fireEvent.change(screen.getByPlaceholderText('Re-enter password'), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByText(/at least 8 characters/i)).toBeInTheDocument();

    wrap(<LoginPage />);
    expect(screen.getByRole('button', { name: /sign in to codecraft/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /forgot password/i })).toHaveAttribute('href', '/forgot-password');
  });

  it('validates GitHub URL and honors autoIndex setting in ConnectRepoCard', async () => {
    const spy = vi.spyOn(repositoryService, 'connect').mockResolvedValue({
      id: 'repo-1',
      name: 'micrograd',
      full_name: 'karpathy/micrograd',
      github_url: 'https://github.com/karpathy/micrograd',
      default_branch: 'master',
      status: 'pending',
      progress_percent: 0,
      primary_languages: {},
      frameworks: [],
      databases: [],
      entry_points: [],
      api_endpoints: [],
      important_dependencies: [],
      total_files: 0,
      indexed_files: 0,
      total_functions: 0,
      total_classes: 0,
      total_lines: 0,
      size_bytes: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    const onConnected = vi.fn();

    wrap(<ConnectRepoCard autoIndex={false} onConnected={onConnected} />);
    const input = screen.getByPlaceholderText('https://github.com/owner/repository');
    fireEvent.change(input, { target: { value: 'http://evil.local/repo' } });
    expect(screen.getByText(/Format: https:\/\/github\.com\/owner\/repo/i)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'https://github.com/karpathy/micrograd' } });
    fireEvent.click(screen.getByRole('button', { name: /connect repository/i }));

    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith('https://github.com/karpathy/micrograd', false);
      expect(onConnected).toHaveBeenCalledTimes(1);
    });
  });

  it('handles ChatInput Enter submit vs Shift+Enter and clickable CitationBadge', () => {
    const onSend = vi.fn();
    const onCit = vi.fn();

    wrap(
      <>
        <ChatInput onSend={onSend} />
        <CitationBadge
          citation={{
            file_path: 'src/auth.py',
            start_line: 10,
            end_line: 25,
            verified: true,
          }}
          onClick={onCit}
        />
        <SeverityBadge severity="critical" />
      </>
    );

    const textarea = screen.getByPlaceholderText(/Ask anything about this repository/i);
    fireEvent.change(textarea, { target: { value: 'How does auth work?' } });
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();

    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false });
    expect(onSend).toHaveBeenCalledWith('How does auth work?');

    const citBtn = screen.getByRole('button', { name: /src\/auth\.py/i });
    fireEvent.click(citBtn);
    expect(onCit).toHaveBeenCalledTimes(1);
    expect(screen.getByText('critical')).toBeInTheDocument();
  });

  it('displays clear Index action when RepositoryCard is in pending status', () => {
    const repo: Repository = {
      id: 'r1',
      name: 'demo',
      full_name: 'octocat/demo',
      github_url: 'https://github.com/octocat/demo',
      default_branch: 'main',
      status: 'pending',
      progress_percent: 0,
      primary_languages: { python: 3 },
      frameworks: [],
      databases: [],
      entry_points: [],
      api_endpoints: [],
      important_dependencies: [],
      total_files: 0,
      indexed_files: 0,
      total_functions: 0,
      total_classes: 0,
      total_lines: 0,
      size_bytes: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const onReindex = vi.fn();
    wrap(
      <RepositoryCard
        repo={repo}
        onOpenWorkspace={vi.fn()}
        onAskAI={vi.fn()}
        onReindex={onReindex}
        onDelete={vi.fn()}
      />
    );
    const indexBtn = screen.getByRole('button', { name: /index/i });
    expect(indexBtn).toBeEnabled();
    fireEvent.click(indexBtn);
    expect(onReindex).toHaveBeenCalledWith(repo);
    expect(screen.getByRole('button', { name: /workspace/i })).toBeDisabled();
  });

  it('renders live 8B multimodal indexing telemetry counters and safe Cancel trigger', () => {
    const onCancel = vi.fn();
    wrap(
      <IndexingVisualizer
        status="embedding"
        progress={72}
        stageMessage="Embedding 40 chunks..."
        filesDiscovered={25}
        filesParsed={25}
        chunksGenerated={64}
        imagesDiscovered={4}
        imagesSelected={2}
        textChunksEmbedded={28}
        imageEmbeddingsCompleted={2}
        vectorsStored={30}
        failedChunks={0}
        speedPerSec={6.4}
        durationSeconds={4.5}
        onCancel={onCancel}
      />
    );
    expect(screen.getByText('64')).toBeInTheDocument();
    expect(screen.getByText('2/4')).toBeInTheDocument();
    expect(screen.getByText('28')).toBeInTheDocument();
    expect(screen.getByText('30')).toBeInTheDocument();
    expect(screen.getByText('6.4/s')).toBeInTheDocument();
    expect(screen.getByText('4.5s')).toBeInTheDocument();
    const cancelBtn = screen.getByRole('button', { name: /cancel/i });
    fireEvent.click(cancelBtn);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('supports multimodal SearchPage modality tabs and image preview rendering', async () => {
    expect(isImageAssetPath('docs/architecture.PNG')).toBe(true);
    expect(isImageAssetPath('assets/flow.jpeg')).toBe(true);
    expect(isImageAssetPath('src/app.py')).toBe(false);

    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = vi.fn();
    }
    setStoredToken('test-token');
    vi.spyOn(authService, 'me').mockResolvedValue({
      id: 'user-1',
      full_name: 'Tester',
      email: 'tester@example.com',
      is_active: true,
      created_at: new Date().toISOString(),
    });
    const repo: Repository = {
      id: 'repo-8b',
      name: 'micrograd',
      full_name: 'karpathy/micrograd',
      github_url: 'https://github.com/karpathy/micrograd',
      default_branch: 'main',
      status: 'completed',
      progress_percent: 100,
      primary_languages: { python: 2 },
      frameworks: [],
      databases: [],
      entry_points: ['micrograd/engine.py'],
      api_endpoints: [],
      important_dependencies: [],
      total_files: 4,
      indexed_files: 4,
      total_functions: 12,
      total_classes: 3,
      total_lines: 200,
      size_bytes: 4096,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    vi.spyOn(repositoryService, 'list').mockResolvedValue([repo]);
    vi.spyOn(explorerService, 'getImageBlobUrl').mockResolvedValue('blob:http://localhost/diagram-1');
    const searchSpy = vi.spyOn(searchService, 'query').mockResolvedValue({
      repository_id: 'repo-8b',
      query: 'architecture diagram',
      total_results: 1,
      results: [
        {
          file_path: 'docs/architecture.png',
          source_type: 'image',
          modality: 'text_image',
          language: 'image',
          symbol_name: 'architecture.png',
          symbol_type: 'image',
          start_line: 1,
          end_line: 1,
          score: 0.94,
          match_type: 'hybrid',
          snippet: 'Architecture diagram of autograd engine',
          image_width: 800,
          image_height: 600,
          imports: [],
        },
      ],
    });

    wrap(
      <RepoProvider>
        <SearchPage />
      </RepoProvider>
    );

    const imagesTab = await screen.findByRole('tab', { name: /images/i });
    const searchInput = screen.getByPlaceholderText(/Show the architecture diagram/i);
    fireEvent.change(searchInput, { target: { value: 'architecture diagram' } });
    fireEvent.click(imagesTab);

    await waitFor(() => {
      expect(searchSpy).toHaveBeenCalledWith(
        'repo-8b',
        expect.objectContaining({
          query: 'architecture diagram',
          source_filter: 'images',
        })
      );
    });
    expect(await screen.findByAltText('docs/architecture.png')).toHaveAttribute(
      'src',
      'blob:http://localhost/diagram-1'
    );
    expect(screen.getByText('800×600')).toBeInTheDocument();
    setStoredToken(null);
  });

  it('renders Reference 1 LandingPage with authentic capabilities, 8 features, and 3 workflow steps', () => {
    wrap(<LandingPage />);
    expect(screen.getByText(/Understand Your Code\./i)).toBeInTheDocument();
    expect(screen.getByText(/Build with Intelligence\./i)).toBeInTheDocument();
    expect(screen.getByText('AI-POWERED SOFTWARE ENGINEERING')).toBeInTheDocument();
    expect(screen.getByText('Everything You Need to Understand Your Codebase')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'AI Code Mentor' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Intelligent Bug Analysis' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Documentation Generator' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Connect Your Repository' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Get Started/i })[0]).toHaveAttribute('href', '/signup');
    expect(screen.getByRole('link', { name: /Start Exploring/i })).toHaveAttribute('href', '/signup');
  });

  it('renders Reference 2 GlassSidebar grouped sections cleanly', () => {
    wrap(
      <RepoProvider>
        <GlassSidebar
          collapsed={false}
          onToggleCollapse={vi.fn()}
          mobileOpen={false}
          onCloseMobile={vi.fn()}
        />
      </RepoProvider>
    );
    expect(screen.getByText('MAIN')).toBeInTheDocument();
    expect(screen.getByText('AI TOOLS')).toBeInTheDocument();
    expect(screen.getByText('CODE QUALITY')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Dashboard/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /My Repositories/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Settings/i })).toBeInTheDocument();
  });

  it('renders API Usage & Token Limits panel and integrates a new NVIDIA API key cleanly', async () => {
    const updateSpy = vi.spyOn(settingsService, 'updateApiKey').mockResolvedValue({
      updated: true,
      verified: true,
      verification_detail: 'NVIDIA Chat API key: Connected (nvidia/nemotron-3.5-super-vl-120b-a12b)',
      nvidia_configured: true,
      embedding_configured: true,
      nvidia_api_key_masked: 'nvapi-••••wxyz',
      embedding_api_key_masked: 'nvapi-••••wxyz',
      using_shared_embedding_key: true,
      services: {
        overall_status: 'online',
        checked_at: new Date().toISOString(),
        services: [
          { name: 'NVIDIA API', status: 'online', detail: 'Connected' },
          { name: 'Embedding Service', status: 'online', detail: 'Connected' },
        ],
      },
    });
    const onRefresh = vi.fn();

    wrap(
      <RepoProvider>
        <GlassNavbar onOpenMobileMenu={vi.fn()} isFullScreen={false} onToggleFullScreen={vi.fn()} />
        <ApiUsagePanel
          onRefreshUsage={onRefresh}
          usage={{
            chat_model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
            embedding_model: 'nvidia/nemotron-3.5-embed-8b',
            nvidia_configured: true,
            embedding_configured: true,
            nvidia_api_key_masked: 'nvapi-••••abcd',
            embedding_api_key_masked: 'nvapi-••••abcd',
            using_shared_embedding_key: true,
            limits: {
              max_prompt_tokens: 3500,
              user_max_output_tokens: 1024,
              max_output_tokens_cap: 2048,
              session_token_budget: 100000,
              retrieval_top_k: 5,
              max_context_chars: 7500,
              embedding_max_input_tokens: 8192,
              embedding_batch_size: 16,
              embedding_dimensions: 4096,
              max_repo_size_mb: 100,
              max_repo_files: 2500,
            },
            session_llm: {
              requests: 3,
              prompt_tokens: 1500,
              completion_tokens: 600,
              reasoning_tokens: 0,
              total_tokens: 2100,
              remaining_tokens: 97900,
              usage_percent: 2.1,
            },
            persistent_llm: {
              requests: 8,
              prompt_tokens: 4000,
              completion_tokens: 1400,
              reasoning_tokens: 0,
              total_tokens: 5400,
            },
            embeddings: {
              total_requests: 5,
              total_tokens: 9200,
              total_vectors_stored: 120,
              repositories_indexed: 1,
            },
            recent_events: [],
          }}
        />
        <ApiKeyIntegrationCard
          nvidiaConfigured={true}
          nvidiaKeyMasked="nvapi-••••abcd"
          embeddingConfigured={true}
          embeddingKeyMasked="nvapi-••••abcd"
          usingSharedEmbeddingKey={true}
        />
      </RepoProvider>
    );

    const expectedSessionRatio = `${(2100).toLocaleString()} / ${(100000).toLocaleString()}`;
    expect(screen.getByRole('button', { name: /expand tab full screen/i })).toBeInTheDocument();
    expect(screen.getByText(/API Usage & Token Limits/i)).toBeInTheDocument();
    expect(
      screen.getByText((_c, el) => el?.tagName === 'SPAN' && el?.textContent?.trim() === expectedSessionRatio)
    ).toBeInTheDocument();
    expect(screen.getByText((5400).toLocaleString())).toBeInTheDocument();

    const keyInput = screen.getByPlaceholderText(/Replace nvapi-••••abcd/i);
    fireEvent.change(keyInput, { target: { value: 'nvapi-new-key-9876543210wxyz' } });
    fireEvent.click(screen.getByRole('button', { name: /Connect & Apply Key/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({
        nvidia_api_key: 'nvapi-new-key-9876543210wxyz',
        nvidia_embedding_api_key: undefined,
        use_same_key_for_embeddings: true,
        verify_key: true,
        reset_session_usage: false,
      });
    });
    expect(await screen.findByText(/Connected & verified/i)).toBeInTheDocument();
    expect((keyInput as HTMLInputElement).value).toBe('');
  });

  it('lays out Architecture graph nodes in balanced non-overlapping 2D columns', () => {
    const sampleNodes = Array.from({ length: 12 }, (_, idx) => ({
      id: `src/mod_${idx}.py`,
      label: `mod_${idx}.py`,
      file_path: `src/mod_${idx}.py`,
      layer: idx < 2 ? 'frontend' : idx < 8 ? 'backend' : 'tests',
      language: 'python',
      line_count: 80,
      symbol_count: 4,
      is_entry_point: idx === 0,
      in_degree: idx % 3,
      out_degree: 2,
      imports: [],
      position: { x: idx * 600, y: 0 },
    }));

    const laidOut = computeReadableLayout(sampleNodes, []);
    const uniqueRows = new Set(laidOut.map((n) => n.position.y));
    const uniqueCols = new Set(laidOut.map((n) => n.position.x));
    const coords = new Set(laidOut.map((n) => `${n.position.x},${n.position.y}`));

    expect(coords.size).toBe(12);
    expect(uniqueRows.size).toBeGreaterThanOrEqual(3);
    expect(uniqueCols.size).toBeLessThanOrEqual(4);
  });

  it('caches ExecutionFlow analysis across remounts without re-spending LLM tokens', async () => {
    setStoredToken('fake-jwt-token');
    vi.spyOn(authService, 'me').mockResolvedValue({
      id: 'user-cache-1',
      full_name: 'Cache Tester',
      email: 'cache@codecraft.dev',
      is_active: true,
      created_at: new Date().toISOString(),
    });
    vi.spyOn(repositoryService, 'list').mockResolvedValue([
      {
        id: 'repo-cache-1',
        name: 'demo',
        full_name: 'octocat/demo',
        github_url: 'https://github.com/octocat/demo',
        default_branch: 'main',
        status: 'completed',
        progress_percent: 100,
        primary_languages: { python: 2 },
        frameworks: [],
        databases: [],
        entry_points: ['main.py'],
        api_endpoints: [],
        important_dependencies: [],
        total_files: 2,
        indexed_files: 2,
        vectors_stored: 4,
        total_functions: 2,
        total_classes: 0,
        total_lines: 40,
        size_bytes: 800,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ]);
    vi.spyOn(functionService, 'list').mockResolvedValue([]);
    const analyzeSpy = vi.spyOn(executionFlowService, 'analyze').mockResolvedValue({
      repository_id: 'repo-cache-1',
      analysis_type: 'static',
      disclaimer: 'Static call graph',
      entry_points: [{ file_path: 'main.py', symbol: 'main', kind: 'entry', line: 1 }],
      call_paths: [],
      frontend_backend_flows: [],
      mermaid_diagram: 'graph TD; A-->B;',
      ai_explanation: 'Cached AI summary output.',
    });

    const Wrapper: React.FC<{ showFlow: boolean }> = ({ showFlow }) => (
      <RepoProvider>{showFlow ? <ExecutionFlowPage /> : <div>Other Tab</div>}</RepoProvider>
    );

    const view = wrap(<Wrapper showFlow={true} />);
    await waitFor(() => expect(analyzeSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Cached AI summary output.')).toBeInTheDocument();

    // Navigate away and back without page refresh: must render cached summary with ZERO new API calls
    view.rerender(
      <MotionConfig reducedMotion="always">
        <ThemeProvider>
          <AuthProvider>
            <AnalysisCacheProvider>
              <MemoryRouter>
                <Wrapper showFlow={false} />
              </MemoryRouter>
            </AnalysisCacheProvider>
          </AuthProvider>
        </ThemeProvider>
      </MotionConfig>
    );
    expect(screen.getByText('Other Tab')).toBeInTheDocument();

    view.rerender(
      <MotionConfig reducedMotion="always">
        <ThemeProvider>
          <AuthProvider>
            <AnalysisCacheProvider>
              <MemoryRouter>
                <Wrapper showFlow={true} />
              </MemoryRouter>
            </AnalysisCacheProvider>
          </AuthProvider>
        </ThemeProvider>
      </MotionConfig>
    );

    expect(await screen.findByText('Cached AI summary output.')).toBeInTheDocument();
    expect(analyzeSpy).toHaveBeenCalledTimes(1);
    setStoredToken(null);
  });

  it('displays backend wake-up banner and cold-start error message cleanly on LoginPage', async () => {
    wrap(<LoginPage />);
    act(() => {
      window.dispatchEvent(new CustomEvent('codecraft:backend-waking', { detail: { waking: true, attempt: 1 } }));
    });
    expect(await screen.findByText(/Waking up the backend server from sleep/i)).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new CustomEvent('codecraft:backend-waking', { detail: { waking: false } }));
    });
    await waitFor(() => {
      expect(screen.queryByText(/Waking up the backend server from sleep/i)).not.toBeInTheDocument();
    });

    const coldErr = Object.assign(new Error('Network Error'), { isAxiosError: true, response: undefined });
    expect(extractErrorMessage(coldErr)).toMatch(/waking up from sleep or unreachable/i);
  });
});
