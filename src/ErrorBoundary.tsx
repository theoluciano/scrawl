import { Component, type CSSProperties, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

/**
 * Catches render-phase errors so a single component bug shows a recoverable
 * screen instead of a blank page. The document is auto-saved to localStorage,
 * so reloading restores the user's work (and clears the transient state — e.g.
 * a bad selection — that usually triggered the crash).
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled render error:', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div style={styles.backdrop}>
        <div style={styles.card}>
          <h1 style={styles.title}>Something went wrong</h1>
          <p style={styles.body}>
            The app hit an unexpected error. Your scrawl is saved automatically — reloading
            should bring it right back.
          </p>
          <pre style={styles.detail}>{error.message}</pre>
          <div style={styles.actions}>
            <button style={styles.primary} onClick={() => window.location.reload()}>
              Reload app
            </button>
            <button style={styles.secondary} onClick={() => this.setState({ error: null })}>
              Try again
            </button>
          </div>
        </div>
      </div>
    )
  }
}

const FONT =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'

const styles: Record<string, CSSProperties> = {
  backdrop: {
    position: 'fixed',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    background: '#fafafa',
    fontFamily: FONT,
    zIndex: 1000,
  },
  card: {
    width: '100%',
    maxWidth: 460,
    background: '#fff',
    border: '1px solid #e4e4e7',
    borderRadius: 14,
    padding: '28px 28px 24px',
    boxShadow: '0 8px 28px rgba(0, 0, 0, 0.08)',
  },
  title: {
    margin: '0 0 8px',
    fontSize: 18,
    fontWeight: 600,
    color: '#1a1a1a',
  },
  body: {
    margin: '0 0 16px',
    fontSize: 14,
    lineHeight: 1.5,
    color: '#52525b',
  },
  detail: {
    margin: '0 0 20px',
    padding: '10px 12px',
    background: '#f4f4f5',
    border: '1px solid #e4e4e7',
    borderRadius: 8,
    fontSize: 12.5,
    color: '#3f3f46',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    maxHeight: 160,
    overflow: 'auto',
  },
  actions: {
    display: 'flex',
    gap: 8,
  },
  primary: {
    padding: '8px 16px',
    border: 'none',
    borderRadius: 8,
    background: '#1a1a1a',
    color: '#fff',
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
  },
  secondary: {
    padding: '8px 16px',
    border: '1px solid #e4e4e7',
    borderRadius: 8,
    background: '#fff',
    color: '#3f3f46',
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
  },
}
