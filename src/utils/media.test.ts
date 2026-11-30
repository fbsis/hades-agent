import { describe, expect, it } from 'vitest';
import { getAudioCaptureErrorMessage, getMicrophoneConstraints, SCREEN_CAPTURE_PERMISSION_MESSAGE } from './media';

describe('getMicrophoneConstraints', () => {
  it('uses the system default when no explicit device is selected', () => {
    expect(getMicrophoneConstraints()).toBe(true);
    expect(getMicrophoneConstraints('default')).toBe(true);
  });

  it('targets the selected microphone exactly', () => {
    expect(getMicrophoneConstraints('usb-microphone')).toEqual({
      deviceId: { exact: 'usb-microphone' }
    });
  });
});

describe('getAudioCaptureErrorMessage', () => {
  it('explains a denied microphone permission', () => {
    expect(getAudioCaptureErrorMessage(new Error('MICROPHONE_PERMISSION_DENIED'), false))
      .toContain('Privacidade e Segurança → Microfone');
  });

  it('explains an unavailable selected device', () => {
    expect(getAudioCaptureErrorMessage({ name: 'OverconstrainedError' }, false))
      .toContain('microfone selecionado não está disponível');
  });

  it('uses the system-audio guidance for system capture failures', () => {
    expect(getAudioCaptureErrorMessage(new Error('capture failed'), true))
      .toContain('Gravação de Tela e Áudio do Sistema');
  });

  it('names the screen recording authorization when macOS denied it', () => {
    const message = getAudioCaptureErrorMessage(new Error('capture failed'), true, { screenBlocked: true });
    expect(message).toBe(SCREEN_CAPTURE_PERMISSION_MESSAGE);
    expect(message).toContain('ainda não autorizou esta versão do Metis');
    expect(message).not.toContain('Não foi possível capturar');
  });
});
