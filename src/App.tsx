import React, { Suspense, lazy, useEffect } from 'react'

const CommandBar = lazy(() => import('./components/CommandBar'))
const MiniChat = lazy(() => import('./components/MiniChat'))
const VoiceRecorder = lazy(() => import('./components/VoiceRecorder'))
const Susurro = lazy(() => import('./components/Susurro'))
const SuggestionsPopup = lazy(() => import('./components/SuggestionsPopup'))
const Splash = lazy(() => import('./components/Splash'))
const Settings = lazy(() => import('./components/Settings'))
const FloatingHead = lazy(() => import('./components/FloatingHead'))
const TextActions = lazy(() => import('./components/TextActions'))
const AgendaView = lazy(() => import('./components/AgendaView'))

class TextActionsBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <main className="text-actions-shell"><p className="text-actions-hint" role="alert">Não foi possível abrir as ações de texto.</p><button type="button" onClick={() => location.reload()}>Recarregar painel</button></main>;
    return this.props.children;
  }
}

const App: React.FC = () => {
  const urlParams = new URLSearchParams(globalThis.location.search)
  const windowType = urlParams.get('window')

  useEffect(() => {
    console.log(
      `%c[METIS RENDERER] Window mounted: ${windowType || 'command'}`,
      'color: var(--color-primary-light); font-weight: bold; font-size: 14px;'
    )
    console.log('[METIS RENDERER] Location:', globalThis.location.href)
    console.log('[METIS RENDERER] Document visibilityState:', document.visibilityState)
  }, [windowType])

  let content: React.ReactNode = <CommandBar />

  if (windowType === 'splash') content = <Splash />
  if (windowType === 'chat') content = <MiniChat />
  if (windowType === 'voice') content = <VoiceRecorder />
  if (windowType === 'susurro') content = <Susurro />
  if (windowType === 'suggestions') content = <SuggestionsPopup />
  if (windowType === 'settings') content = <Settings />
  if (windowType === 'floating-head') content = <FloatingHead />
  if (windowType === 'text-actions') content = <TextActions />
  if (windowType === 'agenda') content = <AgendaView />

  return <Suspense fallback={windowType === 'text-actions' ? <main className="text-actions-shell"><p className="text-actions-hint" role="status">Carregando ações de texto…</p></main> : null}>{windowType === 'text-actions' ? <TextActionsBoundary>{content}</TextActionsBoundary> : content}</Suspense>
}

export default App
