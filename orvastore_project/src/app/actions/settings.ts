"use server";

import { assertAdminOnDirectServerAction } from "@/lib/auth/admin-auth";
import {
  type AdminSettingsPayload,
  type AdminSettingsRecord,
  deleteGeminiApiKeyInternal,
  deleteMetaCapiTokenInternal,
  deleteRedexTokenInternal,
  deleteVercelTokenInternal,
  getAdminSettingsInternal,
  getMediaSettingsInternal,
  type RedexSettingsRecord,
  saveMediaSettingsInternal,
  saveSettingsInternal,
  testCourierConnectionInternal,
  testTelegramAlertInternal,
  testTelegramNotificationInternal,
} from "@/lib/settings/server";
import { type MediaSettingsRecord, sanitizeSettingsForClient } from "@/lib/settings/settings-store";

export type { AdminSettingsPayload, AdminSettingsRecord, RedexSettingsRecord };

export async function saveSettingsAction(
  payload: AdminSettingsPayload,
): Promise<{ success: boolean; message: string; settings: AdminSettingsRecord }> {
  await assertAdminOnDirectServerAction();
  const result = await saveSettingsInternal(payload);
  return {
    ...result,
    settings: sanitizeSettingsForClient(result.settings),
  };
}

export async function testTelegramNotificationAction(
  token?: string,
  chatId?: string,
): Promise<{ success: boolean; message: string; alertPreview?: string }> {
  await assertAdminOnDirectServerAction();
  return testTelegramNotificationInternal(token, chatId);
}

export async function testTelegramAlertAction(
  token?: string,
  chatId?: string,
): Promise<{ success: boolean; message: string; alertPreview?: string }> {
  await assertAdminOnDirectServerAction();
  return testTelegramAlertInternal(token, chatId);
}

export async function testCourierConnectionAction(
  providerId: string,
  credentials?: Record<string, string>,
): Promise<{ success: boolean; message: string; latencyMs?: number }> {
  await assertAdminOnDirectServerAction();
  return testCourierConnectionInternal(providerId, credentials);
}

export async function getAdminSettingsAction(): Promise<AdminSettingsRecord> {
  await assertAdminOnDirectServerAction({ allowSsrGet: true });
  const settings = await getAdminSettingsInternal();
  return sanitizeSettingsForClient(settings);
}

export async function deleteRedexTokenAction(): Promise<{ success: boolean; message: string }> {
  await assertAdminOnDirectServerAction();
  return deleteRedexTokenInternal();
}

export async function deleteGeminiApiKeyAction(): Promise<{ success: boolean; message: string }> {
  await assertAdminOnDirectServerAction();
  return deleteGeminiApiKeyInternal();
}

export async function deleteVercelTokenAction(): Promise<{ success: boolean; message: string }> {
  await assertAdminOnDirectServerAction();
  return deleteVercelTokenInternal();
}

export async function deleteMetaCapiTokenAction(): Promise<{ success: boolean; message: string }> {
  await assertAdminOnDirectServerAction();
  return deleteMetaCapiTokenInternal();
}

export async function getMediaSettingsAction(): Promise<MediaSettingsRecord> {
  await assertAdminOnDirectServerAction();
  return getMediaSettingsInternal();
}

export async function saveMediaSettingsAction(media: Partial<MediaSettingsRecord>): Promise<MediaSettingsRecord> {
  await assertAdminOnDirectServerAction();
  return saveMediaSettingsInternal(media);
}
