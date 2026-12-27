import React from 'react';

import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useI18n } from '@/lib/i18n';
import { hostedFontOption } from '@/lib/fontOptions';
import { unloadHostedFont } from '@/lib/fontLoader';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import type { HostedFont } from '@/lib/api/hosted-fonts';
import { useUIStore } from '@/stores/useUIStore';

export const useHostedFontManager = (onFontsChange: (fonts: HostedFont[]) => void) => {
  const hostedFonts = useRuntimeAPIs().hostedFonts;
  const { t } = useI18n();
  const [fonts, setFonts] = React.useState<HostedFont[]>([]);
  const [supported, setSupported] = React.useState(true);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const [uploadProgress, setUploadProgress] = React.useState<number | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [runtimeEpoch, setRuntimeEpoch] = React.useState(0);
  const runtimeGeneration = React.useRef(0);

  React.useEffect(() => subscribeRuntimeEndpointChanged(() => {
    runtimeGeneration.current += 1;
    setFonts([]);
    setError(null);
    setLoading(true);
    setUploading(false);
    setUploadProgress(null);
    setDeletingId(null);
    setRuntimeEpoch(runtimeGeneration.current);
  }), []);
  React.useEffect(() => onFontsChange(fonts), [fonts, onFontsChange]);

  React.useEffect(() => {
    const generation = runtimeEpoch;
    let current = true;
    setLoading(true);
    setError(null);
    if (!hostedFonts) {
      setSupported(false);
      setLoading(false);
      return () => { current = false; };
    }
    void hostedFonts.list().then((result) => {
      if (!current || generation !== runtimeGeneration.current) return;
      if (result.status === 'unsupported') {
        setSupported(false);
        setFonts([]);
        return;
      }
      setSupported(true);
      setFonts(result.fonts);
    }).catch(() => {
      if (current && generation === runtimeGeneration.current) {
        setError(t('settings.openchamber.visual.hostedFonts.loadFailed'));
      }
    }).finally(() => {
      if (current && generation === runtimeGeneration.current) setLoading(false);
    });
    return () => { current = false; };
  }, [hostedFonts, runtimeEpoch, t]);

  const upload = React.useCallback(async (file: File) => {
    if (!hostedFonts) return;
    const generation = runtimeEpoch;
    if (generation !== runtimeGeneration.current) return;
    setUploading(true);
    setUploadProgress(0);
    setError(null);
    try {
      const font = await hostedFonts.upload(file, {
        onProgress: (loaded, total) => {
          if (generation === runtimeGeneration.current) {
            setUploadProgress(total > 0 ? Math.round((loaded / total) * 100) : null);
          }
        },
      });
      if (generation !== runtimeGeneration.current) return;
      setFonts((current) => [...current, font]);
    } catch (cause) {
      if (generation === runtimeGeneration.current) {
        setError(cause instanceof Error && cause.message ? cause.message : t('settings.openchamber.visual.hostedFonts.uploadFailed'));
      }
    } finally {
      if (generation === runtimeGeneration.current) {
        setUploading(false);
        setUploadProgress(null);
      }
    }
  }, [hostedFonts, runtimeEpoch, t]);

  const remove = React.useCallback(async (font: HostedFont) => {
    if (!hostedFonts) return;
    const generation = runtimeEpoch;
    if (generation !== runtimeGeneration.current) return;
    setDeletingId(font.id);
    setError(null);
    try {
      await hostedFonts.remove(font.id);
      if (generation !== runtimeGeneration.current) return;
      unloadHostedFont(font.id);
      const option = hostedFontOption(font.id);
      const state = useUIStore.getState();
      if (state.uiFont === option) state.setUiFont('system');
      if (state.monoFont === option) state.setMonoFont('system-mono');
      setFonts((current) => current.filter((entry) => entry.id !== font.id));
    } catch (cause) {
      if (generation === runtimeGeneration.current) {
        setError(cause instanceof Error && cause.message ? cause.message : t('settings.openchamber.visual.hostedFonts.deleteFailed'));
      }
    } finally {
      if (generation === runtimeGeneration.current) setDeletingId(null);
    }
  }, [hostedFonts, runtimeEpoch, t]);

  return { fonts, supported, loading, error, uploading, uploadProgress, deletingId, upload, remove };
};
