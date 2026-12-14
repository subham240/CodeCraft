import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CodeCraftLogo } from '@/components/ui/CodeCraftLogo';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { LiquidGlass } from '@/components/motion';

export const AuthLayout: React.FC<{
  title: string;
  subtitle: string;
  children: React.ReactNode;
}> = ({ title, subtitle, children }) => (
  <div className="min-h-screen bg-cc-bg text-cc-text relative overflow-hidden flex flex-col justify-between p-4 sm:p-8">
    <div
      aria-hidden="true"
      className="absolute inset-0 cc-arch-grid pointer-events-none opacity-65"
      style={{
        maskImage: 'radial-gradient(ellipse 75% 75% at 50% 45%, black 30%, transparent 100%)',
        WebkitMaskImage: 'radial-gradient(ellipse 75% 75% at 50% 45%, black 30%, transparent 100%)',
      }}
    />
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 bottom-0 h-56"
      style={{
        background:
          'radial-gradient(ellipse 70% 75% at 50% 100%, rgba(255, 155, 53, 0.14) 0%, transparent 72%)',
      }}
    />

    <div className="relative z-10 flex items-center justify-between max-w-6xl w-full mx-auto">
      <Link to="/" aria-label="Return to CodeCraft landing page">
        <CodeCraftLogo size="lg" />
      </Link>
      <ThemeToggle />
    </div>

    <div className="relative z-10 flex-1 flex items-center justify-center py-8">
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-md"
      >
        <LiquidGlass className="p-7 sm:p-8">
          <div className="mb-6">
            <h1 className="text-2xl font-display font-bold text-cc-text">{title}</h1>
            <p className="text-sm text-cc-text-secondary mt-1">{subtitle}</p>
          </div>
          {children}
        </LiquidGlass>
      </motion.div>
    </div>

    <p className="relative z-10 text-center text-xs text-cc-muted">
      CodeCraft — Understand Your Code. Build with Intelligence.
    </p>
  </div>
);
