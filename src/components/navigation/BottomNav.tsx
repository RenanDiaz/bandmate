import type { FC } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import styled, { css } from "styled-components";
import { BOTTOM_TABS, activeBottomTab } from "../navLinks";
import { theme } from "../../theme";

/** Height of the bar above the safe area; `--app-bottom-nav` in design-tokens.css adds the inset. */
export const BOTTOM_NAV_HEIGHT = "56px";

interface BottomNavProps {
  /** Opens the drawer with everything the tabs don't cover. */
  onMore: () => void;
  moreOpen: boolean;
}

/**
 * The phone bottom tab bar (spec app-navigation.md, Phase 1): Home, Songs,
 * Setlists, Shows and More. Rendered for a known user on routes that keep it
 * (`hidesBottomNav`); CSS shows it only below `md`.
 */
export const BottomNav: FC<BottomNavProps> = ({ onMore, moreOpen }) => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const active = activeBottomTab(pathname);

  return (
    <Bar aria-label={t("nav.main")} data-testid="bottom-nav">
      {BOTTOM_TABS.map((link) => (
        <TabLink
          key={link.to}
          to={link.to}
          $active={active === link.to}
          aria-current={active === link.to ? "page" : undefined}
        >
          <i className={`bi ${link.icon}`} aria-hidden="true"></i>
          <TabLabel>{t(link.labelKey)}</TabLabel>
        </TabLink>
      ))}
      <TabButton
        type="button"
        onClick={onMore}
        $active={active === "more" || moreOpen}
        aria-haspopup="dialog"
        aria-expanded={moreOpen}
      >
        <i className="bi bi-three-dots" aria-hidden="true"></i>
        <TabLabel>{t("nav.more")}</TabLabel>
      </TabButton>
    </Bar>
  );
};

const Bar = styled.nav`
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: ${theme.zIndex.fixed};
  display: flex;
  align-items: stretch;
  height: calc(${BOTTOM_NAV_HEIGHT} + env(safe-area-inset-bottom, 0px));
  padding: 0 env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
  background: var(--color-bg-secondary);
  border-top: 1px solid var(--color-border);
  box-shadow: var(--shadow-sm);

  @media (min-width: ${theme.breakpoints.md}) {
    display: none;
  }

  @media print {
    display: none;
  }
`;

const tab = css<{ $active: boolean }>`
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: ${theme.space[1]} 0;
  background: transparent;
  border: none;
  color: ${(props) => (props.$active ? theme.colors.brand.primary : "var(--color-text-secondary)")};
  font-weight: ${(props) => (props.$active ? theme.fontWeights.semibold : theme.fontWeights.medium)};
  text-decoration: none;
  -webkit-tap-highlight-color: transparent;
  cursor: pointer;

  i {
    font-size: 1.25rem;
    line-height: 1;
  }

  &:focus-visible {
    outline: 2px solid ${theme.colors.brand.primary};
    outline-offset: -4px;
    border-radius: ${theme.radius.base};
  }
`;

const TabLink = styled(Link)<{ $active: boolean }>`
  ${tab}

  &:hover {
    color: ${theme.colors.brand.primary};
  }
`;

const TabButton = styled.button<{ $active: boolean }>`
  ${tab}
`;

const TabLabel = styled.span`
  max-width: 100%;
  font-size: 0.6875rem;
  line-height: 1.2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
