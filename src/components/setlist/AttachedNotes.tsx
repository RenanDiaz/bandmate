import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { theme } from "../../theme";

interface AttachedNoteRowProps {
  label: string;
  side: "before" | "after";
  /** Title of the song (or medley) the note travels with, for the accessible name. */
  anchorTitle: string;
  /** Row buttons (editor: edit, ⋮). */
  actions?: ReactNode;
  /** Smaller row: performance mode's sidebar. */
  dense?: boolean;
}

/**
 * A note attached before or after a song (docs/specs/setlist-attached-notes.md
 * §3): an indented row with a link icon, drawn inside its song's block.
 * Presentational: no portals, no service calls.
 */
export function AttachedNoteRow({ label, side, anchorTitle, actions, dense = false }: AttachedNoteRowProps) {
  const { t } = useTranslation();
  const description = t(side === "before" ? "setlists.attachedNotes.beforeSong" : "setlists.attachedNotes.afterSong", {
    title: anchorTitle,
  });
  return (
    <Row $dense={dense} data-testid="attached-note" data-side={side} title={description}>
      <LinkIcon aria-hidden="true">
        <i className="bi bi-link-45deg"></i>
      </LinkIcon>
      <NoteIcon aria-hidden="true">
        <i className="bi bi-sticky"></i>
      </NoteIcon>
      <Label>
        <VisuallyHidden>{description}: </VisuallyHidden>
        {label}
      </Label>
      {actions && <Actions>{actions}</Actions>}
    </Row>
  );
}

/**
 * The block's container when its song has attached notes: the notes and the
 * song's own row stacked, so a drag (the sortable node) moves them together.
 */
export const AttachedBlock = styled.div<{ $isDragging?: boolean }>`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[1]};
  position: relative;
  z-index: ${(props) => (props.$isDragging ? 10 : "auto")};
`;

const Row = styled.div<{ $dense: boolean }>`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  margin-left: ${(props) => (props.$dense ? theme.space[4] : theme.space[6])};
  padding: ${(props) => (props.$dense ? `${theme.space[1]} ${theme.space[2]}` : `${theme.space[2]} ${theme.space[3]}`)};
  border: 1px dashed ${theme.colors.semantic.info};
  border-radius: ${theme.radius.base};
  background: var(--color-bg-secondary);
  font-size: ${(props) => (props.$dense ? theme.fontSizes.bodyXs : theme.fontSizes.bodySm)};
  min-width: 0;

  @media (max-width: ${theme.breakpoints.mdDown}) {
    margin-left: ${theme.space[3]};
  }
`;

const LinkIcon = styled.span`
  color: ${theme.colors.semantic.info};
  flex-shrink: 0;
`;

const NoteIcon = styled.span`
  color: var(--color-text-secondary);
  flex-shrink: 0;
`;

const Label = styled.span`
  flex: 1;
  min-width: 0;
  color: var(--color-text-primary);
  overflow-wrap: anywhere;
`;

const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  flex-shrink: 0;
`;

const VisuallyHidden = styled.span`
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
`;
