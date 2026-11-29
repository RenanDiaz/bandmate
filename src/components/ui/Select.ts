import styled, { css } from "styled-components";
import { theme } from "../../theme";
import { noIosZoom } from "./fields";

/**
 * The app's dropdown: every `<select>` uses this (or `styled(Select)` for
 * layout: width, flex, a min-height), never a new `styled.select` or
 * reactstrap's `<Input type="select">`.
 *
 * - `$size`: `"md"` (default; forms and dialogs, 16px text, 48px tall) or
 *   `"sm"` (toolbars and lists; 14px text, 16px on touch screens so iOS
 *   doesn't zoom).
 * - `$surface`: the background it sits on, `"primary"` (default),
 *   `"secondary"` or `"tertiary"` (the `--color-bg-*` tokens).
 * - `$fullWidth`: a block as wide as its container (form fields under a
 *   label); otherwise it is inline and as wide as its content.
 *
 * The chevron is drawn here, inset like the text: the native arrow ignores
 * `padding-right` and sits against the border. It can shrink below its
 * longest option (`min-width: 0`), so a long country name never widens a
 * column past a phone's screen.
 */

export type SelectSize = "md" | "sm";
export type SelectSurface = "primary" | "secondary" | "tertiary";

const PADDING_X: Record<SelectSize, string> = { md: theme.space[4], sm: theme.space[3] };
const PADDING_Y: Record<SelectSize, string> = { md: theme.space[3], sm: theme.space[2] };
const MIN_HEIGHT: Record<SelectSize, string> = { md: "48px", sm: "36px" };
const CHEVRON_SIZE = "14px";

const CHEVRON =
  "url(\"data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3e%3cpath fill='none' stroke='%23a1a1aa' stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='m2 5 6 6 6-6'/%3e%3c/svg%3e\")";

const sizeCss = (size: SelectSize) => css`
  min-height: ${MIN_HEIGHT[size]};
  padding: ${PADDING_Y[size]} ${PADDING_X[size]};
  padding-right: calc(${PADDING_X[size]} + ${CHEVRON_SIZE} + ${theme.space[2]});
  background-position: right ${PADDING_X[size]} center;
  font-size: ${size === "sm" ? theme.fontSizes.bodySm : theme.fontSizes.body};
  ${size === "sm" ? noIosZoom : ""}
`;

export const Select = styled.select<{ $size?: SelectSize; $surface?: SelectSurface; $fullWidth?: boolean }>`
  -webkit-appearance: none;
  appearance: none;
  min-width: 0;
  max-width: 100%;
  background-color: var(--color-bg-${({ $surface = "primary" }) => $surface});
  background-image: ${CHEVRON};
  background-repeat: no-repeat;
  background-size: ${CHEVRON_SIZE} ${CHEVRON_SIZE};
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.base};
  color: var(--color-text-primary);
  font-family: ${theme.fonts.sans};
  line-height: ${theme.lineHeights.normal};
  cursor: pointer;
  transition:
    border-color ${theme.transitions.fast} ease,
    box-shadow ${theme.transitions.fast} ease;
  ${({ $size = "md" }) => sizeCss($size)}
  ${({ $fullWidth }) => ($fullWidth ? "display: block; width: 100%;" : "")}

  &:hover:not(:focus):not(:disabled) {
    border-color: var(--color-border-strong);
  }

  &:focus {
    outline: none;
    border-color: ${theme.colors.brand.primary};
    box-shadow: 0 0 0 3px rgba(139, 92, 246, 0.1);
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  option,
  optgroup {
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
  }
`;
