import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { theme } from "../../theme";
import type { SetlistLiveMark } from "../../services/setlistsService";

/**
 * "Encore" / "Added live" next to a song that Play next added on stage
 * (docs/specs/perform-play-next.md AC14). Renders nothing without a mark.
 * Presentational: static render tests. Print keeps it (black outline).
 */
export function LiveMarkBadge({ mark }: { mark: SetlistLiveMark | undefined }) {
  const { t } = useTranslation();
  if (!mark) return null;
  return (
    <Badge $kind={mark.kind} title={t(`setlists.liveMark.${mark.kind}Hint`)} data-testid="live-mark-badge">
      <i className={`bi ${mark.kind === "encore" ? "bi-stars" : "bi-lightning-charge"}`} aria-hidden="true"></i>
      {t(`setlists.liveMark.${mark.kind}`)}
    </Badge>
  );
}

const Badge = styled.span<{ $kind: SetlistLiveMark["kind"] }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: ${theme.space[2]};
  padding: 1px ${theme.space[2]};
  border-radius: ${theme.radius.full};
  font-size: ${theme.fontSizes.bodyXs};
  font-weight: ${theme.fontWeights.semibold};
  line-height: 1.6;
  vertical-align: middle;
  white-space: nowrap;
  color: ${(p) => (p.$kind === "encore" ? theme.colors.brand.primaryLight : theme.colors.semantic.info)};
  background: ${(p) => (p.$kind === "encore" ? "rgba(139, 92, 246, 0.15)" : "rgba(6, 182, 212, 0.15)")};
  border: 1px solid currentColor;

  @media print {
    color: #000;
    background: none;
  }
`;
