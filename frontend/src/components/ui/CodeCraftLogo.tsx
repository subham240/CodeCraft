import React from 'react';
import { HolographicLogo } from '@/components/motion';

export const CodeCraftLogo: React.FC<{ size?: 'sm' | 'md' | 'lg'; showText?: boolean }> = ({
  size = 'md',
  showText = true,
}) => <HolographicLogo size={size} showText={showText} />;
