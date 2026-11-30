import type { FC } from "react";
import { useId } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Spinner } from "reactstrap";
import styled, { css } from "styled-components";
import { useBandContext } from "../../context/useBandContext";
import { useAccountActions } from "../../hooks/useAccountActions";
import { openNotificationSettings } from "../notifications/notificationSettingsStore";
import { theme } from "../../theme";

interface AccountShortcutsProps {
  mode: "light" | "dark";
  onToggleMode: () => void;
}

/**
 * The user menu's everyday rows, laid out in the expanded sidebar when the
 * window is tall enough (`SideNav`): offline setlists, notifications,
 * language, theme, About, check for updates. Smaller and quieter than the
 * main links, so it reads as a section of its own. The account itself (who
 * is signed in, "Your name", Sign out) stays in the menu: Sign out wipes the
 * offline copies and is never one stray click away.
 */
export const AccountShortcuts: FC<AccountShortcutsProps> = ({ mode, onToggleMode }) => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { authMode, isOnline } = useBandContext();
  const { language, changeLanguage, checkForUpdate, checkingUpdate } = useAccountActions();
  const headingId = useId();

  const current = (path: string) => (pathname === path ? "page" : undefined);

  return (
    <Section role="group" aria-labelledby={headingId} data-testid="account-shortcuts">
      <Heading id={headingId}>{t("nav.account")}</Heading>

      <Row as={Link} to="/offline" aria-current={current("/offline")}>
        <i className="bi bi-cloud-check" aria-hidden="true"></i>
        <span>{t("offline.manage.menuItem")}</span>
      </Row>

      {/* Reads and writes the server: session and online only (push spec §2.1). */}
      {authMode === "session" && isOnline && (
        <Row type="button" onClick={openNotificationSettings}>
          <i className="bi bi-bell" aria-hidden="true"></i>
          <span>{t("notifications.menuItem")}</span>
        </Row>
      )}

      <LanguageRow>
        <i className="bi bi-globe" aria-hidden="true"></i>
        <span>{t("settings.language")}</span>
        <LanguageButtons role="group" aria-label={t("settings.language")}>
          {(["en", "es"] as const).map((lng) => (
            <LanguageButton
              key={lng}
              type="button"
              $active={language === lng}
              aria-pressed={language === lng}
              onClick={() => changeLanguage(lng)}
            >
              {lng.toUpperCase()}
            </LanguageButton>
          ))}
        </LanguageButtons>
      </LanguageRow>

      <Row type="button" onClick={onToggleMode}>
        <i className={`bi ${mode === "dark" ? "bi-sun" : "bi-moon"}`} aria-hidden="true"></i>
        <span>{mode === "dark" ? t("nav.lightMode") : t("nav.darkMode")}</span>
      </Row>

      <Row as={Link} to="/about" aria-current={current("/about")}>
        <i className="bi bi-info-circle" aria-hidden="true"></i>
        <span>{t("nav.about")}</span>
      </Row>

      <Row type="button" onClick={() => void checkForUpdate()} disabled={checkingUpdate}>
        {checkingUpdate ? <Spinner size="sm" /> : <i className="bi bi-arrow-repeat" aria-hidden="true"></i>}
        <span>{checkingUpdate ? t("pwa.checking") : t("pwa.checkForUpdates")}</span>
      </Row>
    </Section>
  );
};

// Styled Components

const Section = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

const Heading = styled.div`
  padding: 0 ${theme.space[3]} ${theme.space[1]};
  font-size: 0.6875rem;
  font-weight: ${theme.fontWeights.semibold};
  letter-spacing: ${theme.letterSpacing.wider};
  text-transform: uppercase;
  color: var(--color-text-tertiary);
`;

const rowStyles = css`
  display: flex;
  align-items: center;
  gap: ${theme.space[3]};
  width: 100%;
  min-height: 32px;
  padding: ${theme.space[1]} ${theme.space[3]};
  border-radius: ${theme.radius.base};
  font-size: 0.8125rem;
  color: var(--color-text-tertiary);

  > i,
  > .spinner-border {
    flex-shrink: 0;
    width: 24px;
    text-align: center;
    font-size: 1rem;
  }

  > .spinner-border {
    width: 1rem;
    height: 1rem;
    margin: 0 4px;
  }

  > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

const Row = styled.button`
  ${rowStyles}
  background: transparent;
  border: none;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
  transition: background ${theme.transitions.fast} ease, color ${theme.transitions.fast} ease;

  &:hover:not(:disabled),
  &[aria-current="page"] {
    color: var(--color-text-primary);
  }

  &:hover:not(:disabled) {
    background: var(--color-bg-tertiary);
  }

  &:disabled {
    cursor: default;
  }

  &:focus-visible {
    outline: 2px solid ${theme.colors.brand.primary};
    outline-offset: -2px;
  }
`;

const LanguageRow = styled.div`
  ${rowStyles}
`;

const LanguageButtons = styled.div`
  display: flex;
  gap: 2px;
  margin-left: auto;
`;

const LanguageButton = styled.button<{ $active: boolean }>`
  min-width: 30px;
  padding: 1px ${theme.space[2]};
  border-radius: ${theme.radius.sm};
  border: 1px solid ${(props) => (props.$active ? theme.colors.brand.primary : "var(--color-border)")};
  background: ${(props) => (props.$active ? theme.colors.brand.primary : "transparent")};
  color: ${(props) => (props.$active ? "#fff" : "var(--color-text-tertiary)")};
  font-size: 0.6875rem;
  font-weight: ${theme.fontWeights.semibold};
  cursor: pointer;

  &:hover {
    border-color: ${theme.colors.brand.primary};
  }

  &:focus-visible {
    outline: 2px solid ${theme.colors.brand.primary};
    outline-offset: 1px;
  }
`;
