import type { ReactNode } from 'react';
import styled, { css } from 'styled-components';

type BadgeProps = { children: ReactNode; tone?: 'success' | 'info' | 'neutral' };

export function Badge({ children, tone = 'neutral' }: BadgeProps) {
  return <Root $tone={tone}>{children}</Root>;
}

const toneStyles = {
  info: css`color: #146ff5; background: #eaf3ff;`,
  neutral: css`color: #718097; background: #f3f5f8;`,
  success: css`color: #078456; background: #e7f8ef;`,
};

const Root = styled.span<{ $tone: NonNullable<BadgeProps['tone']> }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border-radius: 6px;
  font: 700 9px var(--app-font-family-text);
  ${({ $tone }) => toneStyles[$tone]}
`;
