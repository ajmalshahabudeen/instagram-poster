# `components/ui/` Documentation

## Updated & Core Files

- `components/ui/scroll-area.tsx`
  - **Purpose:** Client `ScrollArea` container that renders React-owned `host` and `viewport` elements and attaches `OverlayScrollbars` via `mountDetachedScrollbars` (`padding: false`, `content: false`) so inner scroll areas use the `os-theme-detached` floating pill scrollbar without React DOM reparenting.
  - **Creation / Updates:** Pre-existing shadcn component; updated from native CSS scrollbar utilities to `OverlayScrollbars` using `mountDetachedScrollbars`.

- Remaining primitives in `components/ui/`
  - **Purpose:** Pre-existing `shadcn` / `react-aria-components` / `@base-ui/react` UI primitives (`accordion.tsx`, `alert-dialog.tsx`, `alert.tsx`, `aspect-ratio.tsx`, `attachment.tsx`, `avatar.tsx`, `badge.tsx`, `breadcrumb.tsx`, `bubble.tsx`, `button-group.tsx`, `button.tsx`, `calendar.tsx`, `card.tsx`, `carousel.tsx`, `chart.tsx`, `checkbox.tsx`, `code-block.tsx`, `collapsible.tsx`, `combobox.tsx`, `command.tsx`, `context-menu.tsx`, `dialog.tsx`, `direction.tsx`, `drawer.tsx`, `dropdown-menu.tsx`, `empty.tsx`, `field.tsx`, `hover-card.tsx`, `input-group.tsx`, `input-otp.tsx`, `input.tsx`, `item.tsx`, `kbd.tsx`, `label.tsx`, `marker.tsx`, `message-scroller.tsx`, `message.tsx`, `native-select.tsx`, `pagination.tsx`, `popover.tsx`, `progress.tsx`, `questionnaire.tsx`, `radio-group.tsx`, `resizable.tsx`, `select.tsx`, `separator.tsx`, `sheet.tsx`, `sidebar.tsx`, `skeleton.tsx`, `slider.tsx`, `sonner.tsx`, `spinner.tsx`, `switch.tsx`, `table.tsx`, `tabs.tsx`, `textarea.tsx`, `toggle-group.tsx`, `toggle.tsx`, `tooltip.tsx`, `trace.tsx`).
  - **Creation / Updates:** Added via `shadcn` prior to this task (with prior repo tweaks such as `carousel.tsx` and `spinner.tsx`).
