"use client";

import { MetaSettingsSection, type MetaSettingsSectionProps } from "./meta-settings-section";

export type MetaGatewayPanelProps = MetaSettingsSectionProps;

export function MetaGatewayPanel(props: MetaGatewayPanelProps) {
  return <MetaSettingsSection {...props} />;
}
