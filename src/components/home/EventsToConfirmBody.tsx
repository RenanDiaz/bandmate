import styled from "styled-components";
import { useTranslation } from "react-i18next";
import { theme } from "../../theme";
import { SecondaryButton } from "../ui/buttons";
import { eventKey } from "../../utils/upcomingEvents";
import type { UpcomingEvent } from "../../utils/upcomingEvents";

/** Rows shown before "Show all (N)" (event-completion AC10). */
export const VISIBLE_TO_CONFIRM = 5;

export type ConfirmOutcome = "completed" | "cancelled";

interface EventsToConfirmBodyProps {
  /** Newest first. Empty → renders nothing. */
  events: UpcomingEvent[];
  /** "es-ES" | "en-US", as Home computes it. */
  locale: string;
  expanded: boolean;
  onToggleExpanded: () => void;
  /** `type-id` of the row whose answer is being saved: its buttons are disabled. */
  busyKey: string | null;
  onAnswer: (event: UpcomingEvent, outcome: ConfirmOutcome) => void;
  onOpen: (event: UpcomingEvent) => void;
}

/**
 * The dashboard's "To confirm" card (event-completion spec, Phase 2):
 * open shows and rehearsals whose day has passed, each with "Yes, it
 * happened" / "It didn't happen". Presentational: loading, writes and
 * toasts live in `EventsToConfirm`.
 */
export const EventsToConfirmBody = ({
  events,
  locale,
  expanded,
  onToggleExpanded,
  busyKey,
  onAnswer,
  onOpen,
}: EventsToConfirmBodyProps) => {
  const { t } = useTranslation();
  if (events.length === 0) return null;

  const visible = expanded ? events : events.slice(0, VISIBLE_TO_CONFIRM);

  return (
    <Section aria-labelledby="events-to-confirm-title" data-testid="events-to-confirm">
      <Header>
        <Title id="events-to-confirm-title">
          <i className="bi bi-patch-question" aria-hidden="true"></i>
          {t("home.toConfirmTitle")}
        </Title>
        <Hint>{t("home.toConfirmHint")}</Hint>
      </Header>
      <List>
        {visible.map((event) => {
          const key = eventKey(event);
          const busy = busyKey === key;
          const isRehearsal = event.type === "rehearsal";
          const date = new Date(event.date + "T00:00:00");
          const place = event.type === "show" ? event.data.venue : event.data.location;
          const name = event.data.name || (isRehearsal ? t("home.rehearsal") : t("home.show"));
          return (
            <Row key={key} data-testid="to-confirm-row">
              <DateBlock $isRehearsal={isRehearsal}>
                <DateWeekday>{date.toLocaleDateString(locale, { weekday: "short" })}</DateWeekday>
                <DateDay>{date.getDate()}</DateDay>
                <DateMonth>{date.toLocaleDateString(locale, { month: "short" })}</DateMonth>
              </DateBlock>
              <Details>
                <NameButton type="button" onClick={() => onOpen(event)}>
                  {name}
                </NameButton>
                <Meta>
                  <EventType $isRehearsal={isRehearsal}>
                    <i className={isRehearsal ? "bi bi-music-note-beamed" : "bi bi-mic"} aria-hidden="true"></i>
                    {isRehearsal ? t("home.rehearsal") : t("home.show")}
                  </EventType>
                  {place && <Place>{place}</Place>}
                </Meta>
              </Details>
              <Actions>
                <AnswerButton
                  type="button"
                  $tone="yes"
                  disabled={busy}
                  onClick={() => onAnswer(event, "completed")}
                >
                  <i className="bi bi-check-circle" aria-hidden="true"></i>
                  {t("home.toConfirmHappened")}
                </AnswerButton>
                <AnswerButton
                  type="button"
                  $tone="no"
                  disabled={busy}
                  onClick={() => onAnswer(event, "cancelled")}
                >
                  <i className="bi bi-x-circle" aria-hidden="true"></i>
                  {t("home.toConfirmDidntHappen")}
                </AnswerButton>
              </Actions>
            </Row>
          );
        })}
      </List>
      {events.length > VISIBLE_TO_CONFIRM && (
        <ToggleRow>
          <TextButton type="button" aria-expanded={expanded} onClick={onToggleExpanded}>
            {expanded ? t("home.showFewerEvents") : t("home.toConfirmShowAll", { count: events.length })}
            <i className={expanded ? "bi bi-chevron-up" : "bi bi-chevron-down"} aria-hidden="true"></i>
          </TextButton>
        </ToggleRow>
      )}
    </Section>
  );
};

const Section = styled.section`
  background: var(--color-bg-secondary);
  border: 1px solid ${theme.colors.semantic.warning}55;
  border-radius: ${theme.radius.lg};
  overflow: hidden;
  margin-bottom: ${theme.space[6]};
`;

const Header = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[1]};
  padding: ${theme.space[3]} ${theme.space[4]};
  border-bottom: 1px solid var(--color-border);
  background: var(--color-bg-tertiary);
`;

const Title = styled.h2`
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-primary);
  margin: 0;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};

  i {
    color: ${theme.colors.semantic.warning};
  }
`;

const Hint = styled.span`
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-tertiary);
`;

const List = styled.div`
  display: flex;
  flex-direction: column;
  padding: ${theme.space[2]};

  > * + * {
    border-top: 1px solid var(--color-border);
  }
`;

const Row = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[3]};
  padding: ${theme.space[2]} ${theme.space[3]};

  /* Phone: the two answers go under the name, full width. */
  @media (max-width: ${theme.breakpoints.mdDown}) {
    display: grid;
    grid-template-columns: 48px minmax(0, 1fr);
    row-gap: ${theme.space[2]};
  }
`;

const DateBlock = styled.div<{ $isRehearsal: boolean }>`
  width: 48px;
  height: 52px;
  background: ${(props) => (props.$isRehearsal ? theme.colors.accent.cyan : theme.gradients.brandPrimary)};
  border-radius: ${theme.radius.md};
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  flex-shrink: 0;
  color: white;
  opacity: 0.85;
`;

const DateWeekday = styled.span`
  font-size: 10px;
  font-weight: ${theme.fontWeights.medium};
  line-height: 1;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  opacity: 0.85;
`;

const DateDay = styled.span`
  font-size: ${theme.fontSizes.bodyLg};
  font-weight: ${theme.fontWeights.bold};
  line-height: 1;
`;

const DateMonth = styled(DateWeekday)``;

const Details = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

const NameButton = styled.button`
  background: none;
  border: none;
  padding: 0;
  text-align: left;
  color: var(--color-text-primary);
  font-weight: ${theme.fontWeights.semibold};
  font-size: ${theme.fontSizes.body};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;

  &:hover {
    color: ${theme.colors.brand.primary};
  }
`;

const Meta = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-tertiary);
  min-width: 0;
`;

const EventType = styled.span<{ $isRehearsal: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  color: ${(props) => (props.$isRehearsal ? theme.colors.accent.cyan : theme.colors.brand.primary)};
`;

const Place = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Actions = styled.div`
  display: flex;
  gap: ${theme.space[2]};
  flex-shrink: 0;

  @media (max-width: ${theme.breakpoints.mdDown}) {
    grid-column: 1 / -1;

    > * {
      flex: 1;
      justify-content: center;
    }
  }
`;

const AnswerButton = styled(SecondaryButton)<{ $tone: "yes" | "no" }>`
  display: inline-flex;
  align-items: center;
  gap: ${theme.space[1]};
  white-space: nowrap;
  font-size: ${theme.fontSizes.bodySm};

  i {
    color: ${(props) => (props.$tone === "yes" ? theme.colors.semantic.success : theme.colors.accent.amber)};
  }

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
`;

const ToggleRow = styled.div`
  display: flex;
  justify-content: center;
  padding: ${theme.space[2]};
  border-top: 1px solid var(--color-border);
`;

const TextButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: ${theme.space[1]};
  background: transparent;
  border: none;
  padding: ${theme.space[1]} ${theme.space[2]};
  color: ${theme.colors.brand.primary};
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.medium};
  cursor: pointer;

  &:hover {
    color: ${theme.colors.brand.primaryHover};
  }
`;
