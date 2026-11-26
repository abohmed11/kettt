import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { FeatureFlags, StoreSettings } from '../types';
import { DEFAULT_FEATURE_FLAGS, DEFAULT_SETTINGS } from '../data/seedData';
import { getSyncInitialState } from '../db/storage';
import { ACTIVATION_VERIFIED_TOKEN, verifyActivationSecret } from '../utils/security';

const SETTINGS_LS_KEY = 'supermarket_pos_settings_v1';

interface PersistedSettingsSlice {
  activationToken: string | null;
  featureFlags: FeatureFlags;
  settings: StoreSettings;
}

interface SettingsContextValue {
  isActivated: boolean;
  featureFlags: FeatureFlags;
  settings: StoreSettings;
  verifyActivationPassword: (password: string) => boolean;
  lockActivation: () => void;
  toggleFeatureFlag: (key: keyof FeatureFlags) => void;
  setFeatureFlag: (key: keyof FeatureFlags, value: boolean) => void;
  setAllFeatureFlags: (value: boolean) => void;
  updateSettings: (partial: Partial<StoreSettings>) => void;
  incrementInvoiceNumber: () => number;
  hydrateSettingsSlice: (slice: {
    isActivated?: boolean;
    featureFlags?: FeatureFlags;
    settings?: StoreSettings;
  }) => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

function loadInitialSettingsSlice(): PersistedSettingsSlice {
  try {
    const raw = localStorage.getItem(SETTINGS_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedSettingsSlice> & { isActivated?: boolean };
      const token =
        parsed.activationToken === ACTIVATION_VERIFIED_TOKEN || parsed.isActivated === true
          ? ACTIVATION_VERIFIED_TOKEN
          : null;
      return {
        activationToken: token,
        featureFlags: { ...DEFAULT_FEATURE_FLAGS, ...(parsed.featureFlags || {}) },
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}), decimals: 0 },
      };
    }
  } catch {
    // ignore
  }

  const dbSync = getSyncInitialState();
  if (dbSync) {
    return {
      activationToken: dbSync.isActivated ? ACTIVATION_VERIFIED_TOKEN : null,
      featureFlags: { ...DEFAULT_FEATURE_FLAGS, ...(dbSync.featureFlags || {}) },
      settings: { ...DEFAULT_SETTINGS, ...(dbSync.settings || {}), decimals: 0 },
    };
  }

  return {
    activationToken: null,
    featureFlags: { ...DEFAULT_FEATURE_FLAGS },
    settings: { ...DEFAULT_SETTINGS },
  };
}

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [slice, setSlice] = useState<PersistedSettingsSlice>(loadInitialSettingsSlice);
  const nextInvoiceRef = useRef<number>(slice.settings.nextInvoiceNumber);

  useEffect(() => {
    nextInvoiceRef.current = slice.settings.nextInvoiceNumber;
  }, [slice.settings.nextInvoiceNumber]);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_LS_KEY, JSON.stringify(slice));
    } catch {
      // ignore quota error
    }
  }, [slice]);

  const isActivated = slice.activationToken === ACTIVATION_VERIFIED_TOKEN;

  const verifyActivationPassword = useCallback((password: string) => {
    if (verifyActivationSecret(password)) {
      setSlice((prev) => ({ ...prev, activationToken: ACTIVATION_VERIFIED_TOKEN }));
      return true;
    }
    return false;
  }, []);

  const lockActivation = useCallback(() => {
    setSlice((prev) => ({ ...prev, activationToken: null }));
  }, []);

  const toggleFeatureFlag = useCallback((key: keyof FeatureFlags) => {
    setSlice((prev) => ({
      ...prev,
      featureFlags: {
        ...prev.featureFlags,
        [key]: !prev.featureFlags[key],
      },
    }));
  }, []);

  const setFeatureFlag = useCallback((key: keyof FeatureFlags, value: boolean) => {
    setSlice((prev) => ({
      ...prev,
      featureFlags: {
        ...prev.featureFlags,
        [key]: value,
      },
    }));
  }, []);

  const setAllFeatureFlags = useCallback((value: boolean) => {
    setSlice((prev) => {
      const updated = { ...prev.featureFlags };
      (Object.keys(updated) as (keyof FeatureFlags)[]).forEach((k) => {
        updated[k] = value;
      });
      return { ...prev, featureFlags: updated };
    });
  }, []);

  const updateSettings = useCallback((partial: Partial<StoreSettings>) => {
    setSlice((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...partial, decimals: 0 },
    }));
  }, []);

  const incrementInvoiceNumber = useCallback(() => {
    const used = nextInvoiceRef.current;
    nextInvoiceRef.current = used + 1;
    setSlice((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        nextInvoiceNumber: Math.max(prev.settings.nextInvoiceNumber + 1, used + 1),
      },
    }));
    return used;
  }, []);

  const hydrateSettingsSlice = useCallback(
    (incoming: { isActivated?: boolean; featureFlags?: FeatureFlags; settings?: StoreSettings }) => {
      setSlice((prev) => ({
        activationToken:
          incoming.isActivated !== undefined
            ? incoming.isActivated
              ? ACTIVATION_VERIFIED_TOKEN
              : null
            : prev.activationToken,
        featureFlags: { ...DEFAULT_FEATURE_FLAGS, ...(incoming.featureFlags || prev.featureFlags) },
        settings: { ...DEFAULT_SETTINGS, ...(incoming.settings || prev.settings), decimals: 0 },
      }));
    },
    []
  );

  return (
    <SettingsContext.Provider
      value={{
        isActivated,
        featureFlags: slice.featureFlags,
        settings: slice.settings,
        verifyActivationPassword,
        lockActivation,
        toggleFeatureFlag,
        setFeatureFlag,
        setAllFeatureFlags,
        updateSettings,
        incrementInvoiceNumber,
        hydrateSettingsSlice,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
};

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}
