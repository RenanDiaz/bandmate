import type { FC, KeyboardEvent, SyntheticEvent } from "react";
import { useId, useRef, useState } from "react";
import styled from "styled-components";
import { theme } from "../../theme";
import { noIosZoom } from "./fields";

export interface SuggestionOption {
  key: string;
  label: string;
  /** Dimmed second line. */
  detail?: string;
}

interface Props {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** The options for the current value, already filtered and ranked. */
  options: readonly SuggestionOption[];
  onPick: (key: string) => void;
  /** Accessible name of the list. */
  listLabel: string;
  placeholder?: string;
}

/**
 * A text field with a list of suggestions under it (ARIA 1.2 combobox,
 * docs/specs/venue-suggestions.md §3). Typing is free: a suggestion is only
 * a shortcut. While the list is open, Enter on a highlighted row picks it
 * without submitting the form, and Escape closes the list without reaching a
 * surrounding reactstrap modal (which closes on Escape's keyup).
 */
export const SuggestionInput: FC<Props> = ({
  id,
  value,
  onChange,
  options,
  onPick,
  listLabel,
  placeholder,
}) => {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const swallowEscapeKeyUp = useRef(false);

  const expanded = open && options.length > 0;
  const activeIndex = active < options.length ? active : -1;

  const close = () => {
    setOpen(false);
    setActive(-1);
  };

  const pick = (key: string) => {
    onPick(key);
    close();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case "ArrowDown":
        if (options.length === 0) return;
        e.preventDefault();
        setOpen(true);
        setActive(expanded ? Math.min(activeIndex + 1, options.length - 1) : 0);
        return;
      case "ArrowUp":
        if (!expanded) return;
        e.preventDefault();
        setActive(Math.max(activeIndex - 1, -1));
        return;
      case "Enter":
        if (!expanded || activeIndex < 0) return;
        e.preventDefault();
        e.stopPropagation();
        pick(options[activeIndex].key);
        return;
      case "Escape":
        if (!expanded) return;
        e.preventDefault();
        e.stopPropagation();
        swallowEscapeKeyUp.current = true;
        close();
        return;
    }
  };

  const handleKeyUp = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && swallowEscapeKeyUp.current) {
      swallowEscapeKeyUp.current = false;
      e.stopPropagation();
    }
  };

  // Keep the focus in the field: a blur would close the list before the
  // click lands (iOS).
  const keepFocus = (e: SyntheticEvent) => e.preventDefault();

  return (
    <Wrapper>
      <Field
        id={id}
        type="text"
        className="form-control"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={
          expanded && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined
        }
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={close}
        onClick={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
      />
      <List id={listId} role="listbox" aria-label={listLabel} hidden={!expanded}>
        {expanded &&
          options.map((option, index) => (
            <Option
              key={option.key}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              $active={index === activeIndex}
              onPointerDown={keepFocus}
              onMouseDown={keepFocus}
              onMouseEnter={() => setActive(index)}
              onClick={() => pick(option.key)}
            >
              <OptionLabel>{option.label}</OptionLabel>
              {option.detail && <OptionDetail>{option.detail}</OptionDetail>}
            </Option>
          ))}
      </List>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  position: relative;
`;

const Field = styled.input`
  background: var(--color-bg-tertiary) !important;
  border: 1px solid var(--color-border) !important;
  color: var(--color-text-primary) !important;
  border-radius: ${theme.radius.base} !important;
  padding: ${theme.space[3]} !important;
  font-size: ${theme.fontSizes.body} !important;
  ${noIosZoom}

  &::placeholder {
    color: var(--color-text-disabled) !important;
  }

  &:focus {
    border-color: ${theme.colors.brand.primary} !important;
    box-shadow: 0 0 0 2px ${theme.colors.brand.primary}30 !important;
  }
`;

const List = styled.ul`
  position: absolute;
  top: calc(100% + ${theme.space[1]});
  left: 0;
  right: 0;
  z-index: ${theme.zIndex.dropdown};
  margin: 0;
  padding: ${theme.space[1]} 0;
  list-style: none;
  max-height: 20rem;
  overflow-y: auto;
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.base};
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);

  &[hidden] {
    display: none;
  }
`;

const Option = styled.li<{ $active: boolean }>`
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-height: 44px;
  padding: ${theme.space[2]} ${theme.space[3]};
  cursor: pointer;
  background: ${({ $active }) => ($active ? "var(--color-bg-tertiary)" : "transparent")};
  border-left: 2px solid
    ${({ $active }) => ($active ? theme.colors.brand.primary : "transparent")};
`;

const OptionLabel = styled.span`
  color: var(--color-text-primary);
  font-size: ${theme.fontSizes.bodySm};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const OptionDetail = styled.span`
  color: var(--color-text-tertiary);
  font-size: ${theme.fontSizes.bodyXs};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
