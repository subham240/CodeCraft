import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Activity,
  ArrowRight,
  Bot,
  Bug,
  Code2,
  FileCode2,
  FileText,
  FolderGit2,
  GitBranch,
  Menu,
  Search,
  Sparkles,
  Terminal,
  Wand2,
  X,
} from 'lucide-react';
import { CodeCraftLogo } from '@/components/ui/CodeCraftLogo';
import { useReducedMotionPref } from '@/components/motion';
import { useAuth } from '@/context/AuthContext';

const FEATURES = [
  {
    title: 'AI Code Mentor',
    description: 'Understand code and ask questions using natural language.',
    icon: Bot,
  },
  {
    title: 'Repository Intelligence',
    description: 'Analyze repositories and understand their internal structure.',
    icon: FolderGit2,
  },
  {
    title: 'Natural Language Repository Search',
    description: 'Find code, functions, and relevant implementation using natural language.',
    icon: Search,
  },
  {
    title: 'Execution Flow Visualization',
    description: 'Understand how functions and components interact.',
    icon: Activity,
  },
  {
    title: 'Function Explorer',
    description: 'Discover functions, their dependencies, and their purpose.',
    icon: Code2,
  },
  {
    title: 'Intelligent Bug Analysis',
    description: 'Identify potential issues and understand their causes.',
    icon: Bug,
  },
  {
    title: 'Code Improvement',
    description: 'Get AI-powered suggestions to improve code quality.',
    icon: Wand2,
  },
  {
    title: 'Documentation Generator',
    description: 'Generate useful technical documentation from existing code.',
    icon: FileText,
  },
];

const STEPS = [
  {
    num: '01',
    title: 'Connect Your Repository',
    description: 'Upload or connect an existing codebase.',
  },
  {
    num: '02',
    title: 'Analyze with AI',
    description: 'Let CodeCraft explore files, functions, relationships, and code structure.',
  },
  {
    num: '03',
    title: 'Understand and Improve',
    description: 'Ask questions, visualize execution, identify issues, and improve your software.',
  },
];

const CAPABILITIES = [
  { label: 'Repository Intelligence', detail: 'Tree-sitter AST & Dependency Mapping' },
  { label: 'AI-Powered Code Exploration', detail: 'File & Line-Cited Answers' },
  { label: 'Intelligent Code Analysis', detail: 'Static Checks & Contextual AI Review' },
  { label: 'Developer Productivity', detail: 'Semantic RAG & Architecture Graphs' },
];

export const LandingPage: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const reducedMotion = useReducedMotionPref();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const primaryHref = isAuthenticated ? '/dashboard' : '/signup';
  const secondaryLoginHref = isAuthenticated ? '/repositories' : '/login';

  return (
    <div id="home" className="min-h-screen bg-[#080807] text-[#F5F3F0] selection:bg-[#FF9B35]/30 selection:text-[#F5F3F0]">
      {/* Top Horizontal Navigation */}
      <header className="sticky top-0 z-50 border-b border-[#292522]/80 bg-[#080807]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <a href="#home" className="shrink-0" aria-label="CodeCraft Home">
            <CodeCraftLogo size="sm" />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm text-[#A6A19B]" aria-label="Landing Navigation">
            <a href="#home" className="hover:text-[#F5F3F0] transition-colors">
              Home
            </a>
            <a href="#features" className="hover:text-[#F5F3F0] transition-colors">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-[#F5F3F0] transition-colors">
              How It Works
            </a>
            <a href="#documentation" className="hover:text-[#F5F3F0] transition-colors">
              Documentation
            </a>
          </nav>

          <div className="hidden md:flex items-center gap-3 shrink-0">
            <Link
              to={secondaryLoginHref}
              className="px-4 py-2 rounded-lg text-sm font-medium text-[#A6A19B] hover:text-[#F5F3F0] border border-[#292522] bg-[#111110] hover:border-[#3D3630] transition-colors"
            >
              {isAuthenticated ? 'Repositories' : 'Login'}
            </Link>
            <Link
              to={primaryHref}
              className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#FF9B35] hover:bg-[#FFA94D] text-[#080807] transition-colors"
            >
              {isAuthenticated ? 'Open Dashboard' : 'Get Started'}
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="md:hidden p-2 rounded-lg border border-[#292522] bg-[#111110] text-[#F5F3F0]"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#292522] bg-[#0B0B0A] px-4 py-4 space-y-3">
            <div className="flex flex-col gap-2 text-sm text-[#A6A19B]">
              <a href="#home" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#F5F3F0]">
                Home
              </a>
              <a href="#features" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#F5F3F0]">
                Features
              </a>
              <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#F5F3F0]">
                How It Works
              </a>
              <a href="#documentation" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#F5F3F0]">
                Documentation
              </a>
            </div>
            <div className="flex items-center gap-2.5 pt-2 border-t border-[#292522]">
              <Link
                to={secondaryLoginHref}
                onClick={() => setMobileMenuOpen(false)}
                className="flex-1 text-center px-4 py-2 rounded-lg text-sm font-medium border border-[#292522] bg-[#111110] text-[#F5F3F0]"
              >
                {isAuthenticated ? 'Repositories' : 'Login'}
              </Link>
              <Link
                to={primaryHref}
                onClick={() => setMobileMenuOpen(false)}
                className="flex-1 text-center px-4 py-2 rounded-lg text-sm font-semibold bg-[#FF9B35] text-[#080807]"
              >
                {isAuthenticated ? 'Dashboard' : 'Get Started'}
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* Hero Section with Architectural Grid & Illuminated Orange Curved Arc */}
      <section className="relative overflow-hidden pt-16 sm:pt-24 pb-24 sm:pb-28">
        {/* Background grid + soft vignette */}
        <div
          aria-hidden="true"
          className="absolute inset-0 cc-arch-grid pointer-events-none"
          style={{
            maskImage: 'radial-gradient(ellipse 80% 75% at 50% 42%, black 35%, transparent 100%)',
            WebkitMaskImage: 'radial-gradient(ellipse 80% 75% at 50% 42%, black 35%, transparent 100%)',
          }}
        />

        {/* Subtle geometric accent crosshairs echoing Reference 1 */}
        <div aria-hidden="true" className="hidden sm:block pointer-events-none">
          <span className="absolute top-14 left-[12%] text-[#FF9B35]/35 font-mono text-xs select-none">+</span>
          <span className="absolute top-20 right-[14%] text-[#FF9B35]/30 font-mono text-xs select-none">+</span>
          <span className="absolute bottom-32 right-[9%] text-[#D58D70]/35 font-mono text-xs select-none">+</span>
        </div>

        {/* Soft orange ambient glow behind lower horizon */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-8 w-[92vw] max-w-[1100px] h-64 rounded-full"
          style={{
            background:
              'radial-gradient(ellipse at 50% 80%, rgba(255, 155, 53, 0.22) 0%, rgba(213, 141, 112, 0.08) 45%, transparent 75%)',
          }}
        />

        <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-[#3B2918] bg-[#140F0A] text-[11px] font-mono uppercase tracking-[0.14em] text-[#FF9B35] mb-7"
          >
            <Sparkles className="w-3.5 h-3.5" />
            AI-POWERED SOFTWARE ENGINEERING
          </motion.div>

          <motion.h1
            initial={reducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.05 }}
            className="font-display font-bold tracking-tight text-4xl sm:text-5xl lg:text-6xl leading-[1.08] text-[#F5F3F0] max-w-4xl mx-auto"
          >
            Understand Your Code.
            <br />
            <span className="text-[#FF9B35]">Build with Intelligence.</span>
          </motion.h1>

          <motion.p
            initial={reducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.1 }}
            className="mt-6 text-base sm:text-lg text-[#A6A19B] max-w-2xl mx-auto leading-relaxed"
          >
            Meet your intelligent coding companion. Explore repositories, understand execution flows,
            discover functions, identify bugs, and improve your code with AI.
          </motion.p>

          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.15 }}
            className="mt-9 flex flex-wrap items-center justify-center gap-3.5"
          >
            <Link
              to={primaryHref}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold bg-[#FF9B35] hover:bg-[#FFA94D] text-[#080807] transition-colors shadow-glow-orange"
            >
              Get Started
              <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href="#features"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-medium bg-[#111110] hover:bg-[#191715] text-[#F5F3F0] border border-[#292522] hover:border-[#D58D70]/60 transition-colors"
            >
              Explore Features
            </a>
          </motion.div>
        </div>

        {/* Signature Glowing Curved Orange Arc */}
        <div
          aria-hidden="true"
          className="relative z-10 mt-16 sm:mt-20 pointer-events-none cc-arc-glow"
        >
          <svg
            viewBox="0 0 1440 140"
            preserveAspectRatio="none"
            className="w-full h-24 sm:h-32 block"
          >
            <defs>
              <linearGradient id="cc-hero-arc-stroke" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#080807" stopOpacity="0" />
                <stop offset="20%" stopColor="#D58D70" stopOpacity="0.45" />
                <stop offset="50%" stopColor="#FF9B35" stopOpacity="1" />
                <stop offset="80%" stopColor="#D58D70" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#080807" stopOpacity="0" />
              </linearGradient>
              <radialGradient id="cc-hero-arc-fill" cx="50%" cy="20%" r="65%">
                <stop offset="0%" stopColor="#FF9B35" stopOpacity="0.22" />
                <stop offset="55%" stopColor="#D58D70" stopOpacity="0.06" />
                <stop offset="100%" stopColor="#080807" stopOpacity="0" />
              </radialGradient>
            </defs>
            <path d="M0,130 Q720,-35 1440,130 L1440,140 L0,140 Z" fill="url(#cc-hero-arc-fill)" />
            <path
              d="M0,130 Q720,-35 1440,130"
              fill="none"
              stroke="url(#cc-hero-arc-stroke)"
              strokeWidth="3.5"
            />
          </svg>
        </div>

        {/* Authentic Product-Oriented Capabilities Row (Zero Fake Stats) */}
        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 -mt-4">
          <p className="text-center text-xs sm:text-sm text-[#A6A19B] mb-6">
            Built for developers who want to understand more than just code.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {CAPABILITIES.map((cap) => (
              <div
                key={cap.label}
                className="rounded-xl border border-[#292522] bg-[#10100F] px-4 py-3.5 text-center"
              >
                <p className="text-sm font-semibold text-[#F5F3F0]">{cap.label}</p>
                <p className="text-xs text-[#77716B] mt-1">{cap.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Authentic Product Preview Section */}
      <section id="preview" className="py-16 border-t border-[#292522]/70 bg-[#0A0A09]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-mono uppercase tracking-wider text-[#D58D70]">
                Inside the Workspace
              </p>
              <h2 className="mt-1.5 text-2xl sm:text-3xl font-display font-bold text-[#F5F3F0]">
                Unified Explorer, Symbol Graph, and Grounded AI Mentor
              </h2>
            </div>
            <p className="text-sm text-[#A6A19B] max-w-md">
              Tree-sitter parses functions, classes, and call paths into persistent ChromaDB vectors so answers cite exact files and lines.
            </p>
          </div>

          <div className="rounded-2xl border border-[#292522] bg-[#090909] overflow-hidden">
            {/* Mock IDE Window Top Chrome */}
            <div className="px-4 py-2.5 border-b border-[#292522] bg-[#10100F] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-[#A6A19B] font-mono">
                <Terminal className="w-3.5 h-3.5 text-[#FF9B35]" />
                <span>CodeCraft Workspace · AST + Semantic Retrieval</span>
              </div>
              <span className="text-[11px] font-mono text-[#D58D70] px-2 py-0.5 rounded bg-[#191715] border border-[#292522]">
                Read-Only Code Analysis
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#292522]">
              {/* Left: Mini Sidebar & Tree */}
              <div className="lg:col-span-3 p-4 space-y-4 bg-[#090909]">
                <div className="space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#77716B]">
                    Workspace Modules
                  </p>
                  {['Code Explorer', 'AI Mentor', 'Execution Flow', 'Function Explorer', 'Bug Analysis'].map((item, idx) => (
                    <div
                      key={item}
                      className={`px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2 ${
                        idx === 0
                          ? 'bg-[#D58D70] text-[#080807] font-semibold'
                          : 'text-[#A6A19B]'
                      }`}
                    >
                      <GitBranch className="w-3.5 h-3.5 shrink-0" />
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
                <div className="pt-3 border-t border-[#292522] space-y-1.5 text-xs font-mono text-[#A6A19B]">
                  <p className="text-[10px] font-sans font-semibold uppercase tracking-wider text-[#77716B]">
                    Repository Files
                  </p>
                  <p className="flex items-center gap-1.5 text-[#F5F3F0]">
                    <FileCode2 className="w-3.5 h-3.5 text-[#FF9B35]" />
                    micrograd/engine.py
                  </p>
                  <p className="flex items-center gap-1.5 pl-3">
                    <Code2 className="w-3 h-3 text-[#77716B]" />
                    Value.backward (L54-69)
                  </p>
                  <p className="flex items-center gap-1.5">
                    <FileCode2 className="w-3.5 h-3.5 text-[#D58D70]" />
                    micrograd/nn.py
                  </p>
                </div>
              </div>

              {/* Center: Highlighted Source Snippet */}
              <div className="lg:col-span-5 p-4 bg-[#0C0C0B] font-mono text-xs leading-relaxed">
                <div className="flex items-center justify-between text-[11px] text-[#77716B] pb-2 mb-2 border-b border-[#292522]">
                  <span>micrograd/engine.py</span>
                  <span className="text-[#FF9B35]">Cited L54–69</span>
                </div>
                <pre className="text-[#A6A19B] overflow-x-auto">
                  <code>
{`def backward(self):
    topo = []
    visited = set()
    def build_topo(v):
        if v not in visited:
            visited.add(v)
            for child in v._prev:
                build_topo(child)
            topo.append(v)`}
                  </code>
                </pre>
                <div className="mt-2 px-2.5 py-1.5 rounded bg-[#FF9B35]/10 border-l-2 border-[#FF9B35] text-[#F5F3F0]">
                  {`    self.grad = 1`}
                  <br />
                  {`    for v in reversed(topo): v._backward()`}
                </div>
              </div>

              {/* Right: Grounded Mentor Answer Preview */}
              <div className="lg:col-span-4 p-4 bg-[#111110] space-y-3">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-[#191715] border border-[#292522] flex items-center justify-center text-[#FF9B35]">
                    <Bot className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#F5F3F0]">AI Code Mentor</p>
                    <p className="text-[11px] text-[#77716B]">Evidence-cited explanation</p>
                  </div>
                </div>
                <p className="text-xs text-[#A6A19B] leading-relaxed">
                  <strong className="text-[#F5F3F0]">Value.backward</strong> constructs a topological ordering of the computation graph via DFS before invoking <code className="text-[#FF9B35]">_backward()</code> in reverse order so gradients propagate from output to leaves.
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <span className="text-[11px] font-mono px-2 py-1 rounded-md bg-[#191715] border border-[#292522] text-[#D58D70]">
                    micrograd/engine.py · L54–69
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 8 Features Grid */}
      <section id="features" className="py-20 border-t border-[#292522]/70 bg-[#080807]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-mono uppercase tracking-wider text-[#FF9B35]">
              Platform Capabilities
            </p>
            <h2 className="mt-2 text-2xl sm:text-4xl font-display font-bold text-[#F5F3F0]">
              Everything You Need to Understand Your Codebase
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {FEATURES.map(({ title, description, icon: Icon }) => (
              <div
                key={title}
                className="group rounded-xl border border-[#292522] bg-[#111110] hover:border-[#FF9B35]/60 hover:bg-[#151412] p-5 flex flex-col justify-between gap-4 transition-colors"
              >
                <div className="w-10 h-10 rounded-lg border border-[#292522] bg-[#191715] group-hover:border-[#FF9B35]/50 flex items-center justify-center text-[#D58D70] group-hover:text-[#FF9B35] transition-colors">
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-display font-semibold text-[#F5F3F0]">{title}</h3>
                  <p className="mt-1.5 text-sm text-[#A6A19B] leading-relaxed">{description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How It Works (3 Steps) */}
      <section id="how-it-works" className="py-20 border-t border-[#292522]/70 bg-[#0B0B0A]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-mono uppercase tracking-wider text-[#D58D70]">
              Workflow
            </p>
            <h2 className="mt-2 text-2xl sm:text-3xl font-display font-bold text-[#F5F3F0]">
              From Repository URL to Architecture Clarity
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {STEPS.map((step) => (
              <div
                key={step.num}
                className="rounded-xl border border-[#292522] bg-[#111110] p-6 space-y-3"
              >
                <span className="inline-block font-mono text-sm font-bold text-[#FF9B35] px-2.5 py-1 rounded bg-[#191715] border border-[#292522]">
                  {step.num}
                </span>
                <h3 className="text-lg font-display font-semibold text-[#F5F3F0]">{step.title}</h3>
                <p className="text-sm text-[#A6A19B] leading-relaxed">{step.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Documentation Reference Band */}
      <section id="documentation" className="py-16 border-t border-[#292522]/70 bg-[#080807]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-2xl border border-[#292522] bg-[#111110] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-mono uppercase tracking-wider text-[#D58D70]">
                Documentation &amp; Technical Architecture
              </p>
              <h2 className="text-xl sm:text-2xl font-display font-bold text-[#F5F3F0]">
                Inspect Architecture, API Contracts, and Setup Guides
              </h2>
              <p className="text-sm text-[#A6A19B]">
                CodeCraft indexes Python, TypeScript, JavaScript, Java, C, C++, HTML, CSS, Markdown documentation, and visual diagrams into isolated ChromaDB collections backed by FastAPI and SQLite.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                to={isAuthenticated ? '/documentation' : '/signup'}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#191715] hover:bg-[#221E1B] text-[#F5F3F0] border border-[#292522] hover:border-[#FF9B35]/60 transition-colors"
              >
                <FileText className="w-4 h-4 text-[#FF9B35]" />
                {isAuthenticated ? 'Open Documentation Generator' : 'Create Account to Generate Docs'}
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Final Orange-Glow CTA */}
      <section className="relative overflow-hidden py-24 border-t border-[#292522]/70 bg-[#080807]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-56"
          style={{
            background:
              'radial-gradient(ellipse 75% 80% at 50% 100%, rgba(255, 155, 53, 0.22) 0%, rgba(213, 141, 112, 0.06) 50%, transparent 80%)',
          }}
        />
        <div className="relative z-10 max-w-3xl mx-auto px-4 text-center space-y-5">
          <h2 className="text-3xl sm:text-4xl font-display font-bold text-[#F5F3F0]">
            Your Codebase Deserves Better Understanding.
          </h2>
          <p className="text-base text-[#A6A19B]">
            Explore your software with an intelligent assistant built for developers.
          </p>
          <div className="pt-2">
            <Link
              to={primaryHref}
              className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl text-sm font-semibold bg-[#FF9B35] hover:bg-[#FFA94D] text-[#080807] transition-colors shadow-glow-orange"
            >
              Start Exploring
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#292522] bg-[#090909] py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-sm">
            <CodeCraftLogo size="sm" />
            <p className="text-xs text-[#77716B]">
              AI-powered software engineering platform for repository exploration, architecture clarity, bug analysis, and code improvement.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-xs text-[#A6A19B]">
            <a href="#features" className="hover:text-[#F5F3F0] transition-colors">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-[#F5F3F0] transition-colors">
              How It Works
            </a>
            <a href="#documentation" className="hover:text-[#F5F3F0] transition-colors">
              Documentation
            </a>
            <Link to="/login" className="hover:text-[#F5F3F0] transition-colors">
              Login
            </Link>
            <Link to="/signup" className="hover:text-[#FF9B35] transition-colors">
              Get Started
            </Link>
          </div>

          <p className="text-xs text-[#77716B]">
            &copy; {new Date().getFullYear()} CodeCraft. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
};
