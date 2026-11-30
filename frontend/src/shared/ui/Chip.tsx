import type { ButtonHTMLAttributes } from 'react';
import styled, { css } from 'styled-components';

type ChipProps = ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean };

export function Chip({ active = false, ...props }: ChipProps) {
  return <Root {...props} $active={active} />;
}

const Root = styled.button<{ $active: boolean }>`
  padding: 7px 9px;
  border: 1px solid #e1e7ef;
  border-radius: 9px;
  color: #536175;
  background: #fff;
  font: 650 10px var(--app-font-family-text);
  cursor: pointer;
  transition: 160ms ease;
  ${({ $active }) => $active && css`border-color: #a7d1ff; color: #146ff5; background: #f5faff;`}
  &:hover { border-color: #ff9c76; color: #dd5426; background: #fff9f7; }
`;
