'use client';

import { CreateBrandForm } from '@/components/CreateBrandForm';
import { SettingsCard } from '@/components/SettingsCard';

/** Creates a brand and opens its Settings, where its team and accounts are set up next. */
export function NewBrand() {
  return (
    <SettingsCard title="Create a brand">
      <p className="text-sm text-muted-foreground">
        Each brand gets its own posts, team and connected accounts.
      </p>
      <CreateBrandForm landOn="settings" />
    </SettingsCard>
  );
}
