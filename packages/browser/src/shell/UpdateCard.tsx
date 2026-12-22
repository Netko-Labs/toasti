/** About's card for updates: what the updater is doing, and the one thing to press. */
import { Text, View } from "@mirinjs/metal";
import { ago } from "../state/commands.ts";
import { RADIUS, SPACE, TYPE, useTheme } from "../theme.ts";
import type { UpdateStatus } from "../updates/updater.ts";
import { Icon, type IconName } from "./icons.tsx";
import { PageButton } from "./page-parts.tsx";
import { useUpdates } from "./updates.ts";

export interface UpdateWords {
  icon: IconName;
  title: string;
  detail: string;
  press?: "check" | "retry" | "install";
  label?: string;
}

export function updateWords(status: UpdateStatus, now: number): UpdateWords {
  switch (status.kind) {
    case "checking":
      return { icon: "arrows-clockwise", title: "Checking for updates", detail: "This takes a moment" };
    case "downloading":
      return { icon: "download", title: "Downloading the update", detail: `${Math.round(status.share * 100)}%, keep browsing` };
    case "ready":
      return { icon: "arrows-clockwise", title: "An update is ready", detail: "Your tabs come back after the restart", press: "install", label: "Restart" };
    case "installing":
      return { icon: "arrows-clockwise", title: "Installing the update", detail: "Toasti restarts by itself" };
    case "undone":
      return { icon: "warning-circle", title: "The last update didn't work", detail: "Toasti went back to the version before it", press: "retry", label: "Try again" };
    case "failed":
      return status.what === "check"
        ? { icon: "warning-circle", title: "Couldn't check for updates", detail: "Check your connection", press: "check", label: "Try again" }
        : { icon: "warning-circle", title: "Couldn't install the update", detail: "You're still on this version", press: "check", label: "Try again" };
    case "current":
      return status.checkedAt === null
        ? { icon: "arrows-clockwise", title: "Updates", detail: "Toasti checks by itself", press: "check", label: "Check now" }
        : { icon: "check-circle", title: "Toasti is up to date", detail: `Checked ${ago(status.checkedAt, now).toLowerCase()}`, press: "check", label: "Check now" };
  }
}

export function UpdateCard(): React.ReactElement | null {
  const theme = useTheme();
  const updates = useUpdates();
  if (!updates) return null;
  const { icon, title, detail, press, label } = updateWords(updates.status, Date.now());
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.md,
        minHeight: 64,
        paddingHorizontal: SPACE.lg,
        borderRadius: RADIUS.card,
        borderWidth: 1,
        borderColor: theme.pageLine,
        backgroundColor: theme.card,
      }}
    >
      <Icon name={icon} size={18} color={theme.mute} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={{ fontSize: TYPE.body, fontWeight: "medium", color: theme.ink }}>{title}</Text>
        <Text style={{ fontSize: TYPE.caption, fontWeight: "medium", color: theme.mute }}>{detail}</Text>
      </View>
      {press && label ? (
        <PageButton label={label} kind={press === "install" ? "primary" : "plain"} height={32} onPress={updates[press]} />
      ) : null}
    </View>
  );
}
