import type { ButtonHTMLAttributes, ReactNode } from 'react';
import styled, { css } from 'styled-components';

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
  size?: 's' | 'm';
  variant?: 'neutral' | 'accent' | 'ghost';
};

export function IconButton({ children, size = 'm', variant = 'neutral', ...props }: IconButtonProps) {
  return <Root {...props} $size={size} $variant={variant}>{children}</Root>;
}

const sizeStyles = {
  s: css`width: 28px; height: 28px; border-radius: 8px;`,
  m: css`width: 34px; height: 34px; border-radius: 10px;`,
};

const variantStyles = {
  accent: css`border-color: transparent; color: #fff; background: #146ff5;`,
  ghost: css`border-color: transparent; color: #728095; background: transparent;`,
  neutral: css`border-color: #e2e7ed; color: #536175; background: #fff;`,
};

const Root = styled.button<{ $size: 's' | 'm'; $variant: 'neutral' | 'accent' | 'ghost' }>`
  display: inline-grid;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid;
  cursor: pointer;
  transition: 160ms ease;
  ${({ $size }) => sizeStyles[$size]}
  ${({ $variant }) => variantStyles[$variant]}
  &:hover { filter: brightness(.97); }
  &:disabled { opacity: .55; cursor: default; }
`;
