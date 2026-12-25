'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type Locale = 'en' | 'ja';

const DICTIONARY = {
  en: {
    navOverview: 'Overview',
    navPatients: 'Patients',
    navAppointments: 'Appointments',
    navInvoices: 'Invoices',
    navTeam: 'Team & Roles',
    navAudit: 'Audit Logs',
    navSecurity: 'Security & 2FA',
    navBilling: 'Plan & Billing',
    activeClinic: 'Active Clinic:',
    signOut: 'Sign Out',
    viewList: 'List View',
    viewCalendar: 'Time-Slot Calendar (JST)',
    careInsurance: 'Health Insurance (保険診療 · 0% Tax)',
    careSelfPay: 'Self-Pay (自由診療 · Taxed)',
    printReceipt: 'Receipt / 領収書',
  },
  ja: {
    navOverview: 'ダッシュボード',
    navPatients: '患者台帳 (カルテ)',
    navAppointments: '予約・受付カレンダー',
    navInvoices: '会計・領収書 (インボイス)',
    navTeam: 'スタッフ権限管理',
    navAudit: '監査ログ (3省2ガイドライン)',
    navSecurity: 'セキュリティ・2段階認証',
    navBilling: 'プラン・ご請求',
    activeClinic: '対象クリニック:',
    signOut: 'ログアウト',
    viewList: '一覧表示',
    viewCalendar: '時間帯予約枠 (JST)',
    careInsurance: '保険診療 (非課税 0%)',
    careSelfPay: '自由診療 (消費税 10%)',
    printReceipt: '領収書・明細書',
  },
} as const;

export type TranslationKey = keyof typeof DICTIONARY.en;

const LOCAL_JP_POSTAL_MAP: Record<string, string> = {
  '1000001': '東京都千代田区千代田',
  '1000005': '東京都千代田区丸の内',
  '1040061': '東京都中央区銀座',
  '1060032': '東京都港区六本木',
  '1500001': '東京都渋谷区神宮前',
  '1500043': '東京都渋谷区道玄坂',
  '1600022': '東京都新宿区新宿',
  '2200012': '神奈川県横浜市西区みなとみらい',
  '4500002': '愛知県名古屋市中村区名駅',
  '5300001': '大阪府大阪市北区梅田',
  '6008216': '京都府京都市下京区東塩小路町',
  '8100001': '福岡県福岡市中央区天神',
};

export async function lookupJapanesePostalCode(raw: string): Promise<string | null> {
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length !== 7) return null;
  if (LOCAL_JP_POSTAL_MAP[digits]) {
    return LOCAL_JP_POSTAL_MAP[digits]!;
  }
  try {
    const res = await fetch(`https://zipcloud.ibsnet.co.jp/api/search?zipcode=${digits}`);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{ address1: string; address2: string; address3: string }>;
    };
    const first = data.results?.[0];
    return first ? `${first.address1}${first.address2}${first.address3}` : null;
  } catch {
    return null;
  }
}

interface LocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: (key: TranslationKey) => string;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'en',
  setLocale: () => undefined,
  t: (key) => DICTIONARY.en[key],
});

const LOCALE_STORAGE_KEY = 'clinic_ui_locale';

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('en');

  useEffect(() => {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored === 'ja' || stored === 'en') {
      setLocaleState(stored);
    }
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    }
  }, []);

  const t = useCallback((key: TranslationKey) => DICTIONARY[locale][key], [locale]);

  return (
    <LocaleContext.Provider value={{ locale, setLocale, t }}>{children}</LocaleContext.Provider>
  );
}

export function useLocale() {
  return useContext(LocaleContext);
}
