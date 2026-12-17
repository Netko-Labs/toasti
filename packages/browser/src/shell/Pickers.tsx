/**
 * The pickers a date, time or colour field asks for (the Pickers board;
 * docs/bridge.md, "Pickers"): drawn in Metal under the field (above it when
 * there is no room), and answered with the
 * value HTML writes. Each kind shows what it needs and no more: a month of
 * days (`date`), with week numbers and whole weeks (`week`), with the time
 * under it (`datetime-local`); the months of a year (`month`); hours and
 * minutes (`time`); and the colour picker (`ColourPicker.tsx`). Placed in the window from the
 * field's page (`state/popups.ts`, `inWindow`), kept inside the window. The picker
 * takes the keyboard as it appears: the arrows move the day (a week with ↑ ↓,
 * a month with Page Up and Down, a year with ⇧), Return answers, Escape puts
 * it away and leaves the field as it was.
 */
import { Text, View } from "@mirinjs/metal";
import { useState } from "react";
import type { Answer, PickerRequest } from "../bridge/protocol.ts";
import {
  addDays,
  addMonths,
  type Clock,
  type Day,
  formatPicked,
  isoWeek,
  MONTHS,
  minuteStep,
  monthGrid,
  type Picked,
  parsePicked,
  sameDay,
  stepClock,
  todayOf,
  withinLimits,
} from "../state/pickers.ts";
import { RADIUS, SHADOW, SPACE, TYPE, useTheme } from "../theme.ts";
import { ColourPicker } from "./ColourPicker.tsx";
import { Icon, type IconName } from "./icons.tsx";

type Respond = (answer: Answer) => void;

/** Each picker's width and its height as drawn, for placing it before it is laid out. */
const SIZE: Record<PickerRequest["kind"], { width: number; height: number }> = {
  date: { width: 292, height: 372 },
  week: { width: 320, height: 372 },
  "datetime-local": { width: 292, height: 424 },
  month: { width: 292, height: 236 },
  time: { width: 232, height: 196 },
  color: { width: 276, height: 360 },
};
const GAP = 6;
const EDGE = 8;

/** Where the picker goes in the window: under the field, above it when only that fits, kept inside. */
export function placePicker(request: PickerRequest, area: { width: number; height: number }): { left: number; top: number } {
  const { width, height } = SIZE[request.kind];
  const below = request.y + request.height + GAP;
  const above = request.y - GAP - height;
  const top = below + height <= area.height - EDGE || above < EDGE ? below : above;
  return {
    left: Math.max(EDGE, Math.min(request.x, area.width - width - EDGE)),
    top: Math.max(EDGE, Math.min(top, area.height - height - EDGE)),
  };
}

export function Picker({ request, answer }: { request: PickerRequest; answer: Respond }): React.ReactElement {
  const [area, setArea] = useState({ width: 1200, height: 800 });
  const at = placePicker(request, area);
  const dismiss = (): void => answer({ id: request.id });
  return (
    <View
      onLayout={(bounds) => setArea((was) => (was.width === bounds.width && was.height === bounds.height ? was : bounds))}
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
    >
      <View accessibilityLabel="Close" occlude onPress={dismiss} onContextMenu={dismiss} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      <View style={{ position: "absolute", left: at.left, top: at.top }}>
        {request.kind === "color" ? (
          <ColourPicker request={request} answer={answer} />
        ) : (
          <TimePicker request={request} answer={answer} />
        )}
      </View>
    </View>
  );
}

/** The raised card every picker sits in. */
export function PickerCard({
  label,
  width,
  onKey,
  children,
}: {
  label: string;
  width: number;
  onKey?: (key: { key: string; shift: boolean }) => void;
  children: React.ReactNode;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="dialog"
      accessibilityLabel={label}
      occlude
      onKeyDown={onKey}
      style={{
        width,
        padding: 14,
        gap: 10,
        borderRadius: RADIUS.card + 2,
        borderWidth: 1,
        borderColor: theme.popLine,
        backgroundColor: theme.panel,
        shadow: SHADOW.sheet,
      }}
    >
      {children}
    </View>
  );
}

/** Today, Clear and Done along the foot. */
export function PickerFoot({
  now,
  onNow,
  clear = "Clear",
  onClear,
  onDone,
}: {
  now?: string;
  onNow?: () => void;
  clear?: string;
  onClear: () => void;
  onDone: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <>
      <View style={{ height: 1, backgroundColor: theme.line }} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
        {now && onNow ? <Quiet label={now} color={theme.accentInk} onPress={onNow} /> : null}
        <View style={{ flex: 1 }} />
        <Quiet label={clear} color={theme.mute} onPress={onClear} />
        <View
          accessibilityRole="button"
          accessibilityLabel="Done"
          onPress={onDone}
          style={{ height: 28, paddingHorizontal: SPACE.md, borderRadius: RADIUS.pill, justifyContent: "center", backgroundColor: theme.accent }}
        >
          <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color: "#FFFFFF" }}>Done</Text>
        </View>
      </View>
    </>
  );
}

function Quiet({ label, color, onPress }: { label: string; color: string; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ height: 28, paddingHorizontal: 10, borderRadius: RADIUS.pill, justifyContent: "center", hoverBackgroundColor: theme.panelHover }}
    >
      <Text style={{ fontSize: TYPE.caption, fontWeight: "semibold", color }}>{label}</Text>
    </View>
  );
}

export function RoundButton({ icon, label, enabled = true, onPress }: { icon: IconName; label: string; enabled?: boolean; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      onPress={enabled ? onPress : undefined}
      style={{
        width: 28,
        height: 28,
        flexShrink: 0,
        borderRadius: RADIUS.pill,
        alignItems: "center",
        justifyContent: "center",
        hoverBackgroundColor: enabled ? theme.panelHover : undefined,
        opacity: enabled ? 1 : 0.35,
      }}
    >
      <Icon name={icon} size={15} color={theme.mute} />
    </View>
  );
}

/** Dates and times: the calendar, the months, or the clock, by the field's kind. */
function TimePicker({ request, answer }: { request: PickerRequest; answer: Respond }): React.ReactElement {
  const { kind, min, max } = request;
  const today = todayOf(new Date());
  const first = parsePicked(kind, request.value);
  const [picked, setPicked] = useState<Picked>(first);
  // The month (or, for `month`, the year) on show: the picked one's, else today's.
  const [shown, setShown] = useState<Day>(() => ({ ...(first.day ?? today), day: 1 }));
  const allowed = (p: Picked): boolean => {
    const value = formatPicked(kind, p);
    return value !== null && withinLimits(value, min, max);
  };
  // Nothing picked puts the picker away, leaving the field as it was; a value past the limits isn't sent.
  const send = (p: Picked): void => {
    const value = formatPicked(kind, p);
    if (value === null) answer({ id: request.id });
    else if (withinLimits(value, min, max)) answer({ id: request.id, value });
  };
  const pickDay = (day: Day, now = false): void => {
    const next = { ...picked, day };
    if (!allowed({ ...next, clock: next.clock ?? { hour: 0, minute: 0 } }) && kind !== "datetime-local") return;
    setPicked(next);
    setShown({ ...day, day: 1 });
    // A day alone answers at once; with a time to set, Done does.
    if (kind !== "datetime-local" || now) send(next);
  };
  const steps = minuteStep(kind, request.step);
  const nowClock = (): Clock => stepClock({ hour: new Date().getHours(), minute: new Date().getMinutes() }, 0, steps);
  const onKey = ({ key, shift }: { key: string; shift: boolean }): void => {
    if (key === "escape") return answer({ id: request.id });
    if (key === "enter") return send(kind === "datetime-local" && picked.day && !picked.clock ? { ...picked, clock: { hour: 0, minute: 0 } } : picked);
    if (kind === "time") {
      const clock = picked.clock ?? nowClock();
      if (key === "up" || key === "down") setPicked({ ...picked, clock: stepClock(clock, key === "up" ? 1 : -1, steps, shift) });
      return;
    }
    const day = picked.day ?? today;
    const moves: Record<string, Day> =
      kind === "month"
        ? { left: addMonths(day, -1), right: addMonths(day, 1), up: addMonths(day, -3), down: addMonths(day, 3), pageup: addMonths(day, -12), pagedown: addMonths(day, 12) }
        : {
            left: addDays(day, -1),
            right: addDays(day, 1),
            up: addDays(day, -7),
            down: addDays(day, 7),
            pageup: addMonths(day, shift ? -12 : -1),
            pagedown: addMonths(day, shift ? 12 : 1),
          };
    const to = moves[key];
    if (!to) return;
    setPicked({ ...picked, day: to });
    setShown({ ...to, day: 1 });
  };
  const clear = (): void => answer({ id: request.id, value: "" });
  const label = kind === "time" ? "Choose a time" : kind === "month" ? "Choose a month" : kind === "week" ? "Choose a week" : "Choose a date";
  if (kind === "time") {
    const clock = picked.clock ?? nowClock();
    return (
      <PickerCard label={label} width={SIZE.time.width} onKey={onKey}>
        <ClockSetter clock={clock} steps={steps} set={(c) => setPicked({ ...picked, clock: c })} />
        <PickerFoot now="Now" onNow={() => send({ day: null, clock: nowClock() })} onClear={clear} onDone={() => send({ ...picked, clock })} />
      </PickerCard>
    );
  }
  if (kind === "month") {
    return (
      <PickerCard label={label} width={SIZE.month.width} onKey={onKey}>
        <Header title={String(shown.year)} back={() => setShown(addMonths(shown, -12))} next={() => setShown(addMonths(shown, 12))} unit="year" />
        <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 4 }}>
          {MONTHS.map((name, index) => {
            const day = { year: shown.year, month: index + 1, day: 1 };
            const on = picked.day?.year === day.year && picked.day.month === day.month;
            const now = today.year === day.year && today.month === day.month;
            return <Cell key={name} label={name.slice(0, 3)} wide on={on} today={now} enabled={allowed({ day, clock: null })} onPress={() => pickDay(day)} />;
          })}
        </View>
        <PickerFoot now="This month" onNow={() => pickDay({ ...today, day: 1 }, true)} onClear={clear} onDone={() => send(picked)} />
      </PickerCard>
    );
  }
  const week = kind === "week";
  const clock = picked.clock;
  return (
    <PickerCard label={label} width={SIZE[kind].width} onKey={onKey}>
      <Header title={`${MONTHS[shown.month - 1]} ${shown.year}`} back={() => setShown(addMonths(shown, -1))} next={() => setShown(addMonths(shown, 1))} unit="month" />
      <Calendar shown={shown} picked={picked.day} today={today} week={week} allowed={(day) => allowed({ day, clock: clock ?? { hour: 0, minute: 0 } })} pick={(day) => pickDay(day)} />
      {kind === "datetime-local" ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <View style={{ flex: 1 }}>
            <TextLabel text="Time" />
          </View>
          <ClockSetter clock={clock ?? { hour: 0, minute: 0 }} steps={steps} compact set={(c) => setPicked({ ...picked, clock: c })} />
        </View>
      ) : null}
      <PickerFoot
        now={week ? "This week" : "Today"}
        onNow={() => pickDay(today, true)}
        onClear={clear}
        onDone={() => send(kind === "datetime-local" && picked.day ? { ...picked, clock: clock ?? { hour: 0, minute: 0 } } : picked)}
      />
    </PickerCard>
  );
}

function TextLabel({ text }: { text: string }): React.ReactElement {
  const theme = useTheme();
  return <Text style={{ fontSize: TYPE.row, fontWeight: "medium", color: theme.ink }}>{text}</Text>;
}

function Header({ title, back, next, unit }: { title: string; back: () => void; next: () => void; unit: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: "semibold", color: theme.ink }}>{title}</Text>
      </View>
      <RoundButton icon="back" label={`Last ${unit}`} onPress={back} />
      <RoundButton icon="forward" label={`Next ${unit}`} onPress={next} />
    </View>
  );
}

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

/** Six weeks from the Monday on or before the 1st; `week` adds ISO week numbers and picks whole weeks. */
function Calendar({
  shown,
  picked,
  today,
  week,
  allowed,
  pick,
}: {
  shown: Day;
  picked: Day | null;
  today: Day;
  week: boolean;
  allowed: (day: Day) => boolean;
  pick: (day: Day) => void;
}): React.ReactElement {
  const theme = useTheme();
  const days = monthGrid(shown.year, shown.month);
  const pickedWeek = picked && week ? isoWeek(picked) : null;
  return (
    <View style={{ gap: 2 }}>
      <View style={{ flexDirection: "row" }}>
        {week ? <Head text="Wk" /> : null}
        {WEEKDAYS.map((name, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the week's fixed days
          <Head key={i} text={name} />
        ))}
      </View>
      {[0, 1, 2, 3, 4, 5].map((row) => {
        const line = days.slice(row * 7, row * 7 + 7);
        const number = isoWeek(line[0] as Day);
        const on = pickedWeek !== null && pickedWeek.year === number.year && pickedWeek.week === number.week;
        return (
          <View
            key={row}
            style={{ flexDirection: "row", borderRadius: RADIUS.pill, backgroundColor: on ? theme.accentWash : undefined }}
          >
            {week ? <Head text={String(number.week)} /> : null}
            {line.map((day) => {
              const out = day.month !== shown.month;
              return (
                <Cell
                  key={`${day.month}-${day.day}`}
                  label={String(day.day)}
                  on={!week && sameDay(day, picked)}
                  today={sameDay(day, today)}
                  out={out}
                  enabled={allowed(day)}
                  onPress={() => pick(day)}
                />
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

function Head({ text }: { text: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flex: 1, height: 24, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontSize: 11, fontWeight: "semibold", color: theme.mute }}>{text}</Text>
    </View>
  );
}

/** A day (a circle) or a month (a pill): filled in the accent when picked, ringed when it is today. */
function Cell({
  label,
  on,
  today,
  out = false,
  wide = false,
  enabled,
  onPress,
}: {
  label: string;
  on: boolean;
  today: boolean;
  out?: boolean;
  wide?: boolean;
  enabled: boolean;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const color = on ? "#FFFFFF" : !enabled || out ? theme.off : today ? theme.accentInk : theme.ink;
  return (
    <View style={{ flex: wide ? undefined : 1, width: wide ? 88 : undefined, alignItems: "center", paddingVertical: 1 }}>
      <View
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: on, disabled: !enabled }}
        onPress={enabled ? onPress : undefined}
        style={{
          width: wide ? 76 : 34,
          height: 34,
          flexShrink: 0,
          borderRadius: RADIUS.pill,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: on ? theme.accent : undefined,
          borderWidth: today && !on ? 1.5 : 0,
          borderColor: theme.accentInk,
          hoverBackgroundColor: on || !enabled ? undefined : theme.panelHover,
        }}
      >
        <Text style={{ fontSize: TYPE.row, fontWeight: on || today ? "bold" : "medium", color }}>{label}</Text>
      </View>
    </View>
  );
}

/** Hours and minutes, each with a step up and down (the minutes by the field's step). */
function ClockSetter({ clock, steps, compact = false, set }: { clock: Clock; steps: number; compact?: boolean; set: (clock: Clock) => void }): React.ReactElement {
  const theme = useTheme();
  // Compact (beside a calendar): − and + in a row; alone: ▲ over ▼, as a clock's wheels turn.
  const first = compact ? -1 : 1;
  const step = (unit: "hour" | "minute", by: number): React.ReactElement => (
    <RoundButton
      icon={compact ? (by < 0 ? "minus" : "plus") : by > 0 ? "up" : "down"}
      label={`${by > 0 ? "Later" : "Earlier"} by ${unit === "hour" ? "an hour" : steps === 1 ? "a minute" : `${steps} minutes`}`}
      onPress={() => set(stepClock(clock, by, steps, unit === "hour"))}
    />
  );
  const part = (value: number, unit: "hour" | "minute"): React.ReactElement => (
    <View style={{ flexDirection: compact ? "row" : "column", alignItems: "center", gap: compact ? 0 : 2 }}>
      {step(unit, first)}
      <View style={{ minWidth: compact ? 28 : 56, alignItems: "center" }}>
        <Text style={{ fontSize: compact ? TYPE.body : 28, fontWeight: "semibold", color: theme.ink }}>{String(value).padStart(2, "0")}</Text>
      </View>
      {step(unit, -first)}
    </View>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: compact ? 2 : SPACE.sm, borderRadius: RADIUS.pill, backgroundColor: compact ? theme.panelHover : undefined, paddingHorizontal: compact ? 4 : 0 }}>
      {part(clock.hour, "hour")}
      <Text style={{ fontSize: compact ? TYPE.body : 28, fontWeight: "semibold", color: theme.mute }}>:</Text>
      {part(clock.minute, "minute")}
    </View>
  );
}
