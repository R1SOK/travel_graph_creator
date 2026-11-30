import type { HTMLAttributes } from 'react';
import styled from 'styled-components';

export const Card = styled.div<HTMLAttributes<HTMLDivElement>>`
  border: 1px solid #e2e7ed;
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 7px 22px rgba(31, 42, 57, 0.07);
`;
