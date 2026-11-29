import type { CSSProperties, ReactNode, Ref } from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { theme } from "../../theme";
import { formatClock } from "../../utils/setlistText";

interface MedleyFrameProps {
  /** The label, or the member titles joined by " → " when unnamed. */
  name: string;
  named: boolean;
  memberCount: number;
  durationSeconds: number;
  /** Drag handle of the block (editor, reorder modes). */
  handle?: ReactNode;
  /** Header buttons (rename, ⋮). */
  actions?: ReactNode;
  /** Replaces the name while renaming. */
  nameEditor?: ReactNode;
  /** The member rows. */
  children: ReactNode;
  frameRef?: Ref<HTMLDivElement>;
  style?: CSSProperties;
  isDragging?: boolean;
  /** Flat-list number shown before the name (detail view numbers a medley once). */
  number?: number;
}

/**
 * The bracket card a medley renders as (docs/specs/setlist-medleys.md §3.1,
 * §3.2): a header with the name, member count and summed duration, then the
 * member rows. Presentational: no portals, no service calls.
 */
export function MedleyFrame({
  name,
  named,
  memberCount,
  durationSeconds,
  handle,
  actions,
  nameEditor,
  children,
  frameRef,
  style,
  isDragging,
  number,
}: MedleyFrameProps) {
  const { t } = useTranslation();
  return (
    <Frame ref={frameRef} style={style} $isDragging={isDragging} data-testid="medley-card">
      <Header>
        {handle}
        {number !== undefined && <Number>{number}</Number>}
        <Icon aria-hidden="true">
          <i className="bi bi-collection-play"></i>
        </Icon>
        <Heading>
          {nameEditor ?? (
            <Name>
              {named ? name : name || t("setlists.medley.medley")}
              {!named && <Tag>{t("setlists.medley.medley")}</Tag>}
            </Name>
          )}
          <Meta>
            {t("setlists.medley.memberCount", { count: memberCount })}
            {durationSeconds > 0 && <> · {formatClock(durationSeconds)}</>}
          </Meta>
        </Heading>
        {actions && <Actions>{actions}</Actions>}
      </Header>
      <Members>{children}</Members>
    </Frame>
  );
}

const Frame = styled.div<{ $isDragging?: boolean }>`
  border: 1px solid ${(props) => (props.$isDragging ? theme.colors.brand.primary : "var(--color-border)")};
  border-left: 3px solid ${theme.colors.brand.primary};
  border-radius: ${theme.radius.base};
  background: ${(props) => (props.$isDragging ? "var(--color-bg-elevated)" : "var(--color-bg-secondary)")};
  box-shadow: ${(props) => (props.$isDragging ? theme.shadows.lg : "none")};
  position: relative;
  z-index: ${(props) => (props.$isDragging ? 10 : "auto")};
`;

const Header = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[3]};
  padding: ${theme.space[3]} ${theme.space[4]};

  @media (max-width: ${theme.breakpoints.lgDown}) {
    gap: ${theme.space[2]};
    padding: ${theme.space[3]};
  }
`;

const Number = styled.div`
  background: ${theme.gradients.brandPrimary};
  color: white;
  min-width: 32px;
  height: 32px;
  border-radius: ${theme.radius.base};
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: ${theme.fontWeights.semibold};
  flex-shrink: 0;
`;

const Icon = styled.span`
  color: ${theme.colors.brand.primary};
  font-size: ${theme.fontSizes.bodyLg};
  flex-shrink: 0;
`;

const Heading = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

const Name = styled.div`
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-primary);
  overflow-wrap: anywhere;
`;

const Tag = styled.span`
  margin-left: ${theme.space[2]};
  font-size: ${theme.fontSizes.bodyXs};
  font-weight: ${theme.fontWeights.medium};
  color: ${theme.colors.brand.primary};
  text-transform: lowercase;
`;

const Meta = styled.div`
  font-size: ${theme.fontSizes.bodyXs};
  color: var(--color-text-secondary);
`;

const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  flex-shrink: 0;
`;

const Members = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[2]};
  padding: 0 ${theme.space[3]} ${theme.space[3]} ${theme.space[5]};

  @media (max-width: ${theme.breakpoints.lgDown}) {
    padding: 0 ${theme.space[2]} ${theme.space[2]} ${theme.space[3]};
  }
`;
