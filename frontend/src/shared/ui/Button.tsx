import type { ButtonHTMLAttributes, ElementType, MouseEventHandler } from 'react';
import { forwardRef } from 'react';
import styled, { css } from 'styled-components';

type ButtonSize = 's' | 'm' | 'l';
type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'ghost';

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled' | 'onClick'> & {
  as?: ElementType;
  disabled?: boolean;
  fullWidth?: boolean;
  href?: string;
  loading?: boolean;
  onClick?: MouseEventHandler<HTMLElement>;
  rel?: string;
  size?: ButtonSize;
  target?: string;
  to?: string;
  variant?: ButtonVariant;
};

const sizeStyles = {
  s: css`
    height: 32px;
    border-radius: 9px;
    padding: 0 12px;
    font-size: 12px;
  `,
  l: css`
    height: 56px;
    border-radius: var(--ds-primitive-radius-500);
    padding: 0 24px;
    font-size: 16px;
  `,
  m: css`
    height: 48px;
    border-radius: var(--ds-primitive-radius-400);
    padding: 0 20px;
    font-size: 15px;
  `,
} satisfies Record<ButtonSize, ReturnType<typeof css>>;

const variantStyles = {
  accent: css`
    border-color: transparent;
    background: #146ff5;
    color: #fff;
  `,
  ghost: css`
    border-color: transparent;
    background: transparent;
    color: var(--ds-color-text-primary);
  `,
  primary: css`
    border-color: transparent;
    background: linear-gradient(90deg, #ff6633, #ff8e2c);
    color: #fff;
  `,
  secondary: css`
    border-color: #e2e7ed;
    background: #fff;
    color: #536175;
  `,
} satisfies Record<ButtonVariant, ReturnType<typeof css>>;

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      children,
      as: asComponent,
      disabled = false,
      fullWidth = false,
      loading = false,
      size = 'm',
      type = 'button',
      variant = 'primary',
      ...props
    },
    ref,
  ) => {
    const isDisabled = disabled || loading;
    const isNativeButton = !asComponent || asComponent === 'button';

    return (
      <Root
        {...props}
        as={asComponent}
        ref={ref}
        aria-disabled={!isNativeButton && isDisabled ? true : undefined}
        disabled={isNativeButton ? isDisabled : undefined}
        type={isNativeButton ? type : undefined}
        $disabled={isDisabled}
        $fullWidth={fullWidth}
        $size={size}
        $variant={variant}
      >
        {loading ? 'Загрузка...' : children}
      </Root>
    );
  },
);

Button.displayName = 'Button';

const Root = styled.button<{
  $disabled: boolean;
  $fullWidth: boolean;
  $size: ButtonSize;
  $variant: ButtonVariant;
}>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: ${({ $fullWidth }) => ($fullWidth ? '100%' : 'auto')};
  border: 1px solid;
  font-family: var(--app-font-family-text);
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  outline: 0;
  text-decoration: none;
  transition:
    background-color 160ms ease,
    border-color 160ms ease,
    color 160ms ease,
    opacity 160ms ease;
  user-select: none;
  -webkit-tap-highlight-color: transparent;

  ${({ $size }) => sizeStyles[$size]}
  ${({ $variant }) => variantStyles[$variant]}

  &:not(:disabled):hover {
    filter: brightness(0.98);
    transform: translateY(-1px);
  }

  &:disabled,
  &[aria-disabled='true'] {
    cursor: default;
    opacity: ${({ $disabled }) => ($disabled ? 0.56 : 1)};
    pointer-events: ${({ $disabled }) => ($disabled ? 'none' : 'auto')};
  }
`;
