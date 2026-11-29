import { theme } from "../../theme";

/**
 * Add to any text field or select styled under 16px. iOS zooms the page into
 * a field below 16px when it gets focus; on touch screens it gets 16px,
 * with a mouse it keeps its compact size.
 */
export const noIosZoom = `
  @media (pointer: coarse) {
    font-size: ${theme.fontSizes.body};
  }
`;

/**
 * A chevron of our own for a styled select, inset like the text (`inset`, the
 * select's horizontal padding). The native arrow ignores `padding-right` and
 * sits against the right border. Add it after the select's `background` and
 * `padding` (it sets their longhands). Mid grey so it reads on the dark and
 * the light theme.
 */
export const selectChevron = (inset: string = theme.space[4]) => `
  -webkit-appearance: none;
  appearance: none;
  padding-right: calc(${inset} + 14px + ${theme.space[2]});
  background-image: url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3e%3cpath fill='none' stroke='%23a1a1aa' stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='m2 5 6 6 6-6'/%3e%3c/svg%3e");
  background-repeat: no-repeat;
  background-position: right ${inset} center;
  background-size: 14px 14px;
`;
