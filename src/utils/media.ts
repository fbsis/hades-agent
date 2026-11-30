export const getMicrophoneConstraints = (inputDeviceId?: string): boolean | MediaTrackConstraints => (
  inputDeviceId && inputDeviceId !== 'default'
    ? { deviceId: { exact: inputDeviceId } }
    : true
);

export const SCREEN_CAPTURE_PERMISSION_MESSAGE =
  'O macOS ainda não autorizou esta versão do Metis a gravar a tela e o áudio do sistema. '
  + 'Abra Ajustes do Sistema → Privacidade e Segurança → Gravação de Tela e Áudio do Sistema, '
  + 'ative o Metis e reabra o aplicativo.';

export const getAudioCaptureErrorMessage = (
  error: unknown,
  isSystemAudio: boolean,
  options: { screenBlocked?: boolean } = {}
) => {
  if (isSystemAudio) {
    // A denied screen recording permission is the usual cause and deserves its
    // own wording: the fix lives in a different settings pane than the rest.
    return options.screenBlocked
      ? SCREEN_CAPTURE_PERMISSION_MESSAGE
      : 'Não foi possível capturar o áudio do sistema. Verifique a permissão de Gravação de Tela e Áudio do Sistema para o Metis.';
  }

  const name = error && typeof error === 'object' && 'name' in error
    ? String(error.name)
    : '';
  const message = error instanceof Error ? error.message : '';
  if (name === 'NotAllowedError' || message === 'MICROPHONE_PERMISSION_DENIED') {
    return 'O acesso ao microfone está bloqueado. Ative o Metis em Ajustes do Sistema → Privacidade e Segurança → Microfone e reinicie o aplicativo.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'O microfone selecionado não está disponível. Conecte o dispositivo ou escolha outro em Configurações → Áudio.';
  }
  if (name === 'NotReadableError') {
    return 'O microfone não pôde ser iniciado. Verifique se o dispositivo está conectado e disponível.';
  }
  return 'Não foi possível iniciar o microfone. Verifique a permissão e o dispositivo selecionado.';
};
