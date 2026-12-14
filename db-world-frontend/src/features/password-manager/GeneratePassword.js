import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Container, FormControlLabel, IconButton,
  LinearProgress, Stack, TextField, Typography,
} from '@mui/material';
import { ContentCopyRounded } from '@mui/icons-material';
import { useT, getFieldSx } from '@shared/theme';
import usePageMeta from '@shared/hooks/usePageMeta';
import EditorialSections from '@shared/content/EditorialSections';
import { pageContent, pageMeta } from '@shared/content/siteContent';
import CommonServices from '@shared/services/CommonServices';
import { GenerationError, POOLS, generateForPolicy } from './generatorUtils';
import { generatorStrength } from './passwordUtils';

const CATEGORIES = { upper: 'Uppercase', lower: 'Lowercase', numbers: 'Digits', symbols: 'Symbols' };

export default function GeneratePassword() {
  const T = useT();
  usePageMeta(pageMeta('generator').title, { description: pageMeta('generator').description });
  const [mode, setMode] = useState('password');
  const [options, setOptions] = useState({
    length: 18, upper: true, lower: true, numbers: true, symbols: true,
    allowedSymbols: POOLS.symbols, excludeCharacters: '', excludeSimilar: false,
    firstLetter: false, minCounts: { upper: 1, lower: 1, numbers: 1, symbols: 1 },
  });
  const [phrase, setPhrase] = useState({ words: 6, separator: '-', capitalize: true, number: true });
  const [pin, setPin] = useState({ length: 6, excludeCharacters: '' });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [copying, setCopying] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [keepHistory, setKeepHistory] = useState(false);
  const [historyRevealed, setHistoryRevealed] = useState(false);
  const [history, setHistory] = useState([]);
  const copySequence = useRef(0);
  const request = mode === 'passphrase' ? phrase : mode === 'pin' ? pin : options;
  const current = result?.request === request && result?.mode === mode ? result : null;
  const strength = useMemo(() => current ? generatorStrength(current.bits) : null, [current]);

  const regenerate = useCallback(() => {
    copySequence.current++;
    setFeedback('');
    setRevealed(false);
    setHistoryRevealed(false);
    try {
      const generated = generateForPolicy(mode, request);
      setResult({ ...generated, request });
      setError('');
    } catch (failure) {
      if (!(failure instanceof GenerationError)) throw failure;
      setResult(null);
      setError(failure.message);
    }
  }, [mode, request]);

  useEffect(() => regenerate(), [regenerate]);
  useEffect(() => () => { copySequence.current++; }, []);

  const manualRegenerate = () => {
    if (keepHistory && current) setHistory(previous => [current.value, ...previous].slice(0, 4));
    regenerate();
  };
  const changeOption = (key, value) => setOptions(previous => ({ ...previous, [key]: value }));
  const toggleCategory = (name, checked) => setOptions(previous => ({
    ...previous, [name]: checked,
    minCounts: { ...previous.minCounts, [name]: checked ? 1 : 0 },
  }));
  const copyValue = async (value, label) => {
    const sequence = ++copySequence.current;
    setCopying(true);
    setFeedback('');
    const copied = await CommonServices.handleCopy(value, { sensitive: true });
    setCopying(false);
    if (sequence !== copySequence.current) return;
    setFeedback(copied.success ? `${label} copied. Clipboard clearing is best effort.` :
      'Copy failed. Reveal and select the value to copy it manually.');
  };
  const numeric = (event) => event.target.value === '' ? '' : Number(event.target.value);
  const field = {
    ...getFieldSx(T), minWidth: 0,
    '& input': { color: T.textPrimary, bgcolor: T.bg, borderRadius: 'inherit' },
    '& .MuiFormHelperText-root': { color: T.textMuted, mt: 1.5 },
  };
  const neutral = {
    color: T.textPrimary, bgcolor: T.bg,
    '&:hover': { bgcolor: T.bg, textDecoration: 'underline' },
  };
  const primary = {
    bgcolor: T.actionPrimary, color: T.actionOnPrimary,
    '&:hover': { bgcolor: T.actionPrimaryHover },
  };

  return (
    <Box component="main" sx={{
      bgcolor: T.bg, color: T.textPrimary, minHeight: '100vh', py: { xs: 3, sm: 5 },
      '& .MuiButtonBase-root': {
        minHeight: theme => theme.spacing(5.5), minWidth: theme => theme.spacing(5.5),
        '&.Mui-focusVisible': { outline: 'solid', outlineColor: T.textPrimary, outlineOffset: 2 },
      },
      '& .MuiFormControlLabel-root': { ml: 0, mr: 0, minWidth: 0 },
      '& .MuiFormControlLabel-label': { overflowWrap: 'anywhere' },
      '@media (prefers-reduced-motion: reduce)': {
        '& *': { animation: 'none !important', transition: 'none !important' },
      },
    }}>
      <Container maxWidth="sm">
        <Stack spacing={3}>
          <Box><Button href="/" sx={neutral}>Back to DB World</Button></Box>
          <Box>
            <Typography component="h1" variant="h3" sx={{ fontWeight: 800, overflowWrap: 'anywhere' }}>
              {pageContent('generator').h1}
            </Typography>
            <Typography sx={{ mt: 2, color: T.textMuted }}>
              Generated on this device using cryptographic randomness. No ads or account required.
            </Typography>
          </Box>

          <Stack direction="row" spacing={1} role="group" aria-label="Generator mode">
            {['password', 'passphrase', 'pin'].map(item => (
              <Button key={item} aria-pressed={mode === item} onClick={() => setMode(item)}
                sx={{
                  flex: 1, textTransform: 'none', minWidth: 0,
                  ...(mode === item ? primary : neutral),
                }}>
                {item === 'pin' ? 'PIN' : item === 'password' ? 'Password' : 'Passphrase'}
              </Button>
            ))}
          </Stack>

          <Box sx={{ p: 3, bgcolor: T.glass, border: 1, borderColor: T.glassBorder, borderRadius: 3 }}>
            <Stack spacing={2}>
              <Typography component="output" aria-label="Generated value" sx={{
                display: 'block', fontFamily: 'monospace', typography: 'h5',
                overflowWrap: 'anywhere', whiteSpace: 'pre-wrap',
              }}>
                {current ? revealed ? current.value : 'Hidden: select Show to reveal' :
                  error ? 'Check your settings below' : 'Generating...'}
              </Typography>
              {strength && <Box>
                <LinearProgress variant="determinate" value={strength.pct} aria-label="Estimated strength"
                  sx={{ bgcolor: T.glassHover, '& .MuiLinearProgress-bar': { bgcolor: T.actionPrimary } }} />
                <Typography sx={{ mt: 1 }}>
                  {strength.label}: {strength.bits} bits (conservative generation estimate)
                </Typography>
                <Typography variant="body2" sx={{ color: T.textMuted }}>
                  Not a crack-time prediction. Website storage and login protections also matter.
                </Typography>
              </Box>}
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
                <Button onClick={manualRegenerate} sx={primary}>Regenerate</Button>
                <Button disabled={!current} onClick={() => setRevealed(value => !value)}
                  aria-pressed={revealed} sx={neutral}>
                  {revealed ? 'Hide' : 'Show'}
                </Button>
                <Button disabled={!current || copying} aria-busy={copying}
                  onClick={() => copyValue(current.value, 'Current value')}
                  startIcon={<ContentCopyRounded />} sx={neutral}>
                  {copying ? 'Copying...' : 'Copy'}
                </Button>
              </Stack>
              <Typography role="status" variant="body2" sx={{ color: T.textMuted }}>{feedback}</Typography>
            </Stack>
          </Box>
          {error && <Alert severity="error" variant="outlined">{error}</Alert>}
          {mode === 'pin' && <Alert severity="warning" variant="outlined">
            Short PINs are not strong account passwords. Use only where failed attempts are limited.
          </Alert>}
          {strength && strength.bits < 60 && mode !== 'pin' && <Alert severity="warning" variant="outlined">
            This policy produces a limited search space. Increase the length or word count where allowed.
          </Alert>}

          <Box component="section" aria-label="Generation settings">
            <Stack spacing={3}>
              {mode === 'password' && <>
                <Typography component="h2" variant="h5">Website rules</Typography>
                <TextField label="Exact password length" type="number" value={options.length}
                  onChange={event => changeOption('length', numeric(event))}
                  slotProps={{ htmlInput: { min: 1, max: 128, step: 1 } }} sx={field}
                  helperText="1 to 128 characters. Short values receive a weakness warning." />
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 3 }}>
                  {Object.entries(CATEGORIES).map(([name, label]) => <Stack key={name} spacing={3}>
                    <FormControlLabel label={label} control={<Checkbox checked={options[name]}
                      onChange={(_, checked) => toggleCategory(name, checked)} />} />
                    <TextField label={`Minimum ${label.toLowerCase()}`} type="number"
                      disabled={!options[name]} value={options.minCounts[name]} sx={field}
                      slotProps={{ htmlInput: { min: 0, max: 128, step: 1 } }}
                      onChange={event => changeOption('minCounts', {
                        ...options.minCounts, [name]: numeric(event),
                      })} />
                  </Stack>)}
                </Box>
                <TextField label="Allowed symbols" value={options.allowedSymbols} disabled={!options.symbols}
                  onChange={event => changeOption('allowedSymbols', event.target.value)} sx={field}
                  helperText="Only these punctuation characters can appear. Duplicates do not increase strength."
                  slotProps={{ htmlInput: { autoComplete: 'off', spellCheck: false, maxLength: 94 } }} />
                <TextField label="Excluded characters" value={options.excludeCharacters} sx={field}
                  onChange={event => changeOption('excludeCharacters', event.target.value)}
                  helperText="These characters are removed before generation, not stripped from the result."
                  slotProps={{ htmlInput: { autoComplete: 'off', spellCheck: false, maxLength: 94 } }} />
                <FormControlLabel label="Exclude look-alike characters" control={
                  <Checkbox checked={options.excludeSimilar}
                    onChange={(_, checked) => changeOption('excludeSimilar', checked)} />} />
                <FormControlLabel label="First character must be a letter" control={
                  <Checkbox checked={options.firstLetter}
                    onChange={(_, checked) => changeOption('firstLetter', checked)} />} />
                <Typography variant="body2" sx={{ color: T.textMuted }}>
                  Category counts are minimums, not exact counts. No arbitrary website-rule detection:
                  check the destination&apos;s instructions. Do not truncate the generated value.
                </Typography>
              </>}
              {mode === 'passphrase' && <>
                <Typography component="h2" variant="h5">Passphrase format</Typography>
                <TextField label="Word count" type="number" value={phrase.words} sx={field}
                  slotProps={{ htmlInput: { min: 3, max: 12, step: 1 } }}
                  onChange={event => setPhrase(previous => ({ ...previous, words: numeric(event) }))} />
                <TextField label="Word separator" value={phrase.separator} sx={field}
                  helperText="One punctuation character, a space, or leave empty."
                  slotProps={{ htmlInput: { maxLength: 1, autoComplete: 'off' } }}
                  onChange={event => setPhrase(previous => ({ ...previous, separator: event.target.value }))} />
                <FormControlLabel label="Capitalise each word" control={
                  <Checkbox checked={phrase.capitalize} onChange={(_, checked) =>
                    setPhrase(previous => ({ ...previous, capitalize: checked }))} />} />
                <FormControlLabel label="Append a random two-digit number" control={
                  <Checkbox checked={phrase.number} onChange={(_, checked) =>
                    setPhrase(previous => ({ ...previous, number: checked }))} />} />
                <Typography variant="body2" sx={{ color: T.textMuted }}>
                  Check the destination&apos;s maximum length. Capitalisation and separators do not add randomness.
                  This is not a wallet recovery phrase.{' '}
                  <Box component="a" href="/licenses/scure-bip39.txt" sx={{ color: T.textPrimary }}>
                    English dictionary: scure-bip39, MIT license
                  </Box>.
                </Typography>
              </>}
              {mode === 'pin' && <>
                <Typography component="h2" variant="h5">PIN settings</Typography>
                <TextField label="PIN length" type="number" value={pin.length} sx={field}
                  slotProps={{ htmlInput: { min: 4, max: 12, step: 1 } }}
                  onChange={event => setPin(previous => ({ ...previous, length: numeric(event) }))} />
                <TextField label="Excluded PIN digits" value={pin.excludeCharacters} sx={field}
                  onChange={event => setPin(previous => ({ ...previous, excludeCharacters: event.target.value }))}
                  slotProps={{ htmlInput: { maxLength: 10, autoComplete: 'off' } }} />
                <Typography variant="body2" sx={{ color: T.textMuted }}>
                  Leading zeroes are preserved. A random static PIN is not a one-time authentication code.
                </Typography>
              </>}
            </Stack>
          </Box>

          <Box component="section" aria-label="Session history" sx={{ display: 'grid', gap: 2 }}>
            <Typography component="h2" variant="h5">Recent values</Typography>
            <FormControlLabel label="Keep recent values in this page session" control={
              <Checkbox checked={keepHistory} onChange={(_, checked) => {
                setKeepHistory(checked);
                setHistory([]);
                setHistoryRevealed(false);
              }} />} />
            <Typography variant="body2" sx={{ color: T.textMuted }}>
              Off by default. When enabled, Regenerate keeps up to four previous values in memory.
              History may use earlier settings. Nothing is saved to a vault automatically.
            </Typography>
            {keepHistory && <Stack spacing={1} sx={{ mt: 2 }}>
              <Stack direction="row" spacing={1}>
                <Button disabled={!history.length} onClick={() => setHistoryRevealed(previous => !previous)}
                  aria-pressed={historyRevealed} sx={neutral}>
                  {historyRevealed ? 'Hide history' : 'Reveal history'}
                </Button>
                <Button color="error" variant="outlined" disabled={!history.length}
                  sx={{ bgcolor: T.bg, '&:hover': { bgcolor: T.bg, textDecoration: 'underline' } }}
                  onClick={() => { setHistory([]); setHistoryRevealed(false); }}>Clear history</Button>
              </Stack>
              {history.map((value, index) => <Stack key={index} direction="row" spacing={1} alignItems="center">
                <Typography sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere', fontFamily: 'monospace' }}>
                  {historyRevealed ? value : `Hidden recent value ${index + 1}`}
                </Typography>
                <IconButton aria-label={`Copy recent value ${index + 1}`}
                  disabled={copying}
                  onClick={() => copyValue(value, `Recent value ${index + 1}`)} sx={neutral}>
                  <ContentCopyRounded />
                </IconButton>
              </Stack>)}
            </Stack>}
          </Box>
          <EditorialSections page="generator" divider />
        </Stack>
      </Container>
    </Box>
  );
}
