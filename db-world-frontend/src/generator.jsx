import React, { useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { Alert, CssBaseline, ThemeProvider, createTheme } from '@mui/material';
import { ThemeTokensProvider, useThemeMode } from '@shared/theme';
import GeneratePassword from '@features/password-manager/GeneratePassword';

class GeneratorBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.error('Password generator failed', error); }
  render() {
    return this.state.failed ?
      <Alert severity="error">Generation is unavailable. Reload the page or use another trusted device.</Alert> :
      this.props.children;
  }
}

function GeneratorApp() {
  const { T, mode } = useThemeMode();
  const theme = useMemo(() => createTheme({
    palette: {
      mode, primary: { main: T.actionPrimary }, error: { main: T.actionDestructive },
      warning: { main: T.warning },
      background: { default: T.bg, paper: T.bg },
      text: { primary: T.textPrimary, secondary: T.textMuted },
    },
    typography: { fontFamily: 'system-ui, sans-serif' },
  }), [T, mode]);
  return <ThemeProvider theme={theme}>
    <CssBaseline />
    <GeneratorBoundary><GeneratePassword /></GeneratorBoundary>
  </ThemeProvider>;
}

createRoot(document.getElementById('root')).render(
  <ThemeTokensProvider><GeneratorApp /></ThemeTokensProvider>,
);
