import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useBandContext } from "../context/useBandContext";
import { useToast } from "../context/useToast";
import { getPwaUpdater } from "../lib/pwaUpdates";
import { updateThisDeviceLocale } from "../lib/pushSupport";

export type AppLanguage = "en" | "es";

/** `en-US` → `en`; anything that isn't Spanish shows as English. */
export function appLanguage(language: string): AppLanguage {
  return language === "es" || language.startsWith("es-") ? "es" : "en";
}

/**
 * The account actions shared by the user menu (`AuthButton`) and the side
 * navigation's account section: switching the language and checking for a new
 * version, with their toasts.
 */
export function useAccountActions() {
  const { t, i18n } = useTranslation();
  const { authMode } = useBandContext();
  const toast = useToast();
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const changeLanguage = useCallback(
    (lng: AppLanguage) => {
      i18n.changeLanguage(lng);
      // Pushes are written in the subscription's language: follow the app's.
      if (authMode === "session") {
        updateThisDeviceLocale(lng).catch((error) => console.warn("Push locale update failed:", error));
      }
    },
    [i18n, authMode]
  );

  /**
   * An installed iOS app has no reload gesture: this is how its user asks for
   * the new version without killing the app. Resolves `true` when the page is
   * about to reload (a version was ready, or there is no service worker).
   */
  const checkForUpdate = useCallback(async (): Promise<boolean> => {
    setCheckingUpdate(true);
    try {
      const updater = getPwaUpdater();
      const result = await updater.checkForUpdate();
      switch (result) {
        case "update-ready":
          toast.info(t("pwa.updating"));
          updater.applyUpdate();
          return true;
        case "up-to-date":
          toast.success(t("pwa.upToDate"));
          return false;
        case "offline":
          toast.warning(t("pwa.checkNeedsConnection"));
          return false;
        case "unsupported":
          window.location.reload();
          return true;
        case "error":
          toast.error(t("pwa.checkFailed"));
          return false;
      }
      return false;
    } finally {
      setCheckingUpdate(false);
    }
  }, [toast, t]);

  return { language: appLanguage(i18n.language), changeLanguage, checkForUpdate, checkingUpdate };
}
