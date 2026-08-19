import type { InputHTMLAttributes } from 'react';
import { forwardRef } from 'react';
import styled from 'styled-components';

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  (props, ref) => <Root {...props} ref={ref} />,
);

TextInput.displayName = 'TextInput';

const Root = styled.input`
  width: 100%;
  min-width: 0;
  border: 0;
  outline: 0;
  color: #334055;
  background: transparent;
  font: 12px var(--app-font-family-text);
  &::placeholder { color: #99a3b1; }
`;
