import type { FC } from "react";
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import styled, { css } from "styled-components";
import { AuthButton } from "../../AuthButton";
import { AccountShortcuts } from "./AccountShortcuts";
import { BandAvatar } from "../BandAvatar";
import { BandSwitcher } from "../BandSwitcher";
import { Logo } from "../Logo";
import { NAV_LINKS, isNavLinkActive } from "../navLinks";
import { useBandContext } from "../../context/useBandContext";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { readSidebarCollapsed, writeSidebarCollapsed } from "../../lib/sidebarPreference";
import { theme } from "../../theme";

/** From here the sidebar can be expanded (spec app-navigation.md §1.1). */
export const SIDEBAR_MIN_WIDTH = "1280px";
/**
 * From here the expanded sidebar lays out the account section
 * (`AccountShortcuts`) instead of keeping it in the menu: logo, band, the
 * links and the section take ≈ 760 px. A 1366 × 768 laptop (≈ 650 px in the
 * browser) keeps the menu.
 */
export const ACCOUNT_SECTION_MIN_HEIGHT = "800px";
const RAIL_WIDTH = "80px";
const SIDEBAR_WIDTH = "240px";

interface SideNavProps {
  mode: "light" | "dark";
  onToggleMode: () => void;
}

/**
 * The signed-in navigation from `md` up (spec app-navigation.md, Phase 2):
 * a rail (80 px, icon over a short label: touch screens have no hover) up to
 * 1279 px, a 240 px sidebar from 1280 px that the user can collapse to the
 * rail (per device). It replaces the top header there; `App` renders it for a
 * known user and CSS hides it below `md`, where the bottom bar takes over.
 * Expanded and at least `ACCOUNT_SECTION_MIN_HEIGHT` tall, the user menu's
 * everyday rows show as a section above the account button.
 */
export const SideNav: FC<SideNavProps> = ({ mode, onToggleMode }) => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { selectedBand, setShowBandSelector } = useBandContext();
  const wideScreen = useMediaQuery(`(min-width: ${SIDEBAR_MIN_WIDTH})`);
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed);
  const [isSwitcherOpen, setIsSwitcherOpen] = useState(false);
  const tallScreen = useMediaQuery(`(min-height: ${ACCOUNT_SECTION_MIN_HEIGHT})`);
  const expanded = wideScreen && !collapsed;
  const accountSection = expanded && tallScreen;

  const toggleCollapsed = () => {
    setCollapsed((value) => {
      writeSidebarCollapsed(!value);
      return !value;
    });
  };

  const themeLabel = mode === "dark" ? t("nav.lightMode") : t("nav.darkMode");

  return (
    <Side $expanded={expanded} data-testid="side-nav" data-expanded={expanded}>
      <Top>
        <LogoLink to="/" aria-label={t("nav.home")} $expanded={expanded}>
          {expanded ? <Logo size={28} variant="full" theme={mode} /> : <Logo size={32} variant="icon" theme={mode} />}
        </LogoLink>

        {selectedBand && (
          <SwitcherWrapper>
            <BandTrigger
              type="button"
              $expanded={expanded}
              onClick={() => setIsSwitcherOpen((open) => !open)}
              aria-label={t("nav.switchBand")}
              aria-expanded={isSwitcherOpen}
              title={expanded ? undefined : selectedBand.name}
            >
              <BandAvatar name={selectedBand.name} avatarUrl={selectedBand.avatar_url} size={expanded ? 32 : 40} initialFallback />
              {expanded && (
                <>
                  <BandName>{selectedBand.name}</BandName>
                  <i className={`bi bi-chevron-${isSwitcherOpen ? "up" : "down"}`} aria-hidden="true"></i>
                </>
              )}
            </BandTrigger>
            <BandSwitcher
              isOpen={isSwitcherOpen}
              onClose={() => setIsSwitcherOpen(false)}
              onManageBands={() => setShowBandSelector(true)}
              placement="beside"
            />
          </SwitcherWrapper>
        )}
      </Top>

      <Links aria-label={t("nav.main")}>
        {NAV_LINKS.map((link) => {
          const active = isNavLinkActive(link, pathname);
          return (
            <NavItem
              key={link.to}
              to={link.to}
              $expanded={expanded}
              $active={active}
              aria-current={active ? "page" : undefined}
            >
              <i className={`bi ${link.icon}`} aria-hidden="true"></i>
              <ItemLabel $expanded={expanded}>{t(link.labelKey)}</ItemLabel>
            </NavItem>
          );
        })}
      </Links>

      <Bottom>
        {accountSection ? (
          <AccountShortcuts mode={mode} onToggleMode={onToggleMode} />
        ) : (
          <ActionButton
            type="button"
            $expanded={expanded}
            onClick={onToggleMode}
            aria-label={expanded ? undefined : themeLabel}
            title={expanded ? undefined : themeLabel}
          >
            <i className={`bi ${mode === "dark" ? "bi-sun-fill" : "bi-moon-fill"}`} aria-hidden="true"></i>
            {expanded && <span>{themeLabel}</span>}
          </ActionButton>
        )}
        <AccountSlot $expanded={expanded}>
          <AuthButton compact={!expanded} placement="above" hideShortcuts={accountSection} />
        </AccountSlot>
        {wideScreen && (
          <ActionButton
            type="button"
            $expanded={expanded}
            onClick={toggleCollapsed}
            aria-label={expanded ? undefined : t("nav.expandSidebar")}
            title={expanded ? undefined : t("nav.expandSidebar")}
          >
            <i className={`bi ${expanded ? "bi-chevron-double-left" : "bi-chevron-double-right"}`} aria-hidden="true"></i>
            {expanded && <span>{t("nav.collapseSidebar")}</span>}
          </ActionButton>
        )}
      </Bottom>
    </Side>
  );
};

// Styled Components

const Side = styled.aside<{ $expanded: boolean }>`
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  position: sticky;
  top: 0;
  width: ${(props) => (props.$expanded ? SIDEBAR_WIDTH : RAIL_WIDTH)};
  height: 100vh;
  height: 100dvh;
  padding: ${theme.space[3]} ${theme.space[2]};
  /* Installed iPad app: the logo / first link stay below the status bar. */
  padding-top: calc(${theme.space[3]} + env(safe-area-inset-top, 0px) + var(--app-status-bar-gap));
  gap: ${theme.space[3]};
  background: var(--color-bg-secondary);
  border-right: 1px solid var(--color-border);
  z-index: ${theme.zIndex.sticky};

  /* Phones: the top bar and the bottom bar instead. */
  @media (max-width: ${theme.breakpoints.mdDown}) {
    display: none;
  }

  @media print {
    display: none !important;
  }
`;

const Top = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[3]};
  padding-bottom: ${theme.space[3]};
  border-bottom: 1px solid var(--color-border);
`;

const LogoLink = styled(Link)<{ $expanded: boolean }>`
  display: flex;
  align-items: center;
  justify-content: ${(props) => (props.$expanded ? "flex-start" : "center")};
  padding: ${(props) => (props.$expanded ? `${theme.space[1]} ${theme.space[2]}` : theme.space[1])};
  text-decoration: none;
`;

const SwitcherWrapper = styled.div`
  position: relative;
`;

const BandTrigger = styled.button<{ $expanded: boolean }>`
  display: flex;
  align-items: center;
  justify-content: ${(props) => (props.$expanded ? "flex-start" : "center")};
  gap: ${theme.space[2]};
  width: 100%;
  padding: ${theme.space[2]};
  background: transparent;
  border: 1px solid transparent;
  border-radius: ${theme.radius.base};
  color: ${theme.colors.brand.primary};
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;

  > i {
    margin-left: auto;
    font-size: ${theme.fontSizes.bodyXs};
  }

  &:hover,
  &[aria-expanded="true"] {
    background: var(--color-bg-tertiary);
    border-color: var(--color-border);
  }
`;

const BandName = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: ${theme.fontWeights.semibold};
  font-size: ${theme.fontSizes.bodySm};
`;

/* The only part that scrolls when the window is short (phone landscape):
   the band switcher and the account menu stay outside any scroll container,
   so their popovers aren't clipped. */
const Links = styled.nav`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: ${theme.space[1]};
`;

const NavItem = styled(Link)<{ $expanded: boolean; $active: boolean }>`
  display: flex;
  align-items: center;
  border-radius: ${theme.radius.base};
  text-decoration: none;
  color: ${(props) => (props.$active ? theme.colors.brand.primary : "var(--color-text-secondary)")};
  background: ${(props) => (props.$active ? "var(--color-bg-tertiary)" : "transparent")};
  font-weight: ${(props) => (props.$active ? theme.fontWeights.semibold : theme.fontWeights.medium)};
  transition: background ${theme.transitions.fast} ease, color ${theme.transitions.fast} ease;
  -webkit-tap-highlight-color: transparent;

  ${(props) =>
    props.$expanded
      ? css`
          gap: ${theme.space[3]};
          padding: ${theme.space[2]} ${theme.space[3]};
          font-size: ${theme.fontSizes.bodySm};

          i {
            font-size: 1.125rem;
            width: 24px;
            text-align: center;
          }
        `
      : css`
          flex-direction: column;
          justify-content: center;
          gap: 2px;
          padding: ${theme.space[2]} 0;
          min-height: 56px;

          i {
            font-size: 1.25rem;
            line-height: 1;
          }
        `}

  &:hover {
    color: ${theme.colors.brand.primary};
    background: var(--color-bg-tertiary);
  }

  &:focus-visible {
    outline: 2px solid ${theme.colors.brand.primary};
    outline-offset: -2px;
  }
`;

const ItemLabel = styled.span<{ $expanded: boolean }>`
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  ${(props) =>
    !props.$expanded &&
    css`
      font-size: 0.6875rem;
      line-height: 1.2;
    `}
`;

const Bottom = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[2]};
  padding-top: ${theme.space[3]};
  border-top: 1px solid var(--color-border);
`;

const ActionButton = styled.button<{ $expanded: boolean }>`
  display: flex;
  align-items: center;
  justify-content: ${(props) => (props.$expanded ? "flex-start" : "center")};
  gap: ${theme.space[3]};
  width: 100%;
  min-height: 40px;
  padding: ${theme.space[2]} ${(props) => (props.$expanded ? theme.space[3] : 0)};
  background: transparent;
  border: 1px solid transparent;
  border-radius: ${theme.radius.base};
  color: var(--color-text-secondary);
  font-size: ${theme.fontSizes.bodySm};
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;

  i {
    font-size: 1.125rem;
    width: 24px;
    text-align: center;
  }

  &:hover {
    color: ${theme.colors.brand.primary};
    background: var(--color-bg-tertiary);
  }
`;

const AccountSlot = styled.div<{ $expanded: boolean }>`
  display: flex;
  justify-content: ${(props) => (props.$expanded ? "stretch" : "center")};
`;
