import React, { forwardRef, useId, useState } from 'react';
import { Box, Button, Dialog, DialogContent, DialogTitle, IconButton, Slide, Tooltip, Typography, useMediaQuery } from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import CloseIcon from '@mui/icons-material/Close';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';

import { useT } from '@shared/theme/ThemeContext';
import { notify } from '@shared/notify';
import CommonServices from '@shared/services/CommonServices';
import MediaInfoDetails from '../../media/MediaInfoDetails';
export { mediaInfoSections } from '../../media/MediaInfoDetails';
const SlideUp = forwardRef(function SlideUp(props, ref) {
  return <Slide direction="up" ref={ref} {...props} />;
});

export function availableMetadata(file) {
  const { filePath: _filePath, ...general } = file?.general || {};
  return { general, video: file?.video || {}, audio: file?.audio || [], subtitle: file?.subtitle || [], technicalInfo: file?.technicalInfo || null };
}

export default function MediaInfoDialog({ open, onClose, file }) {
  const T = useT();
  const theme = useTheme();
  const mobile = useMediaQuery(theme.breakpoints.down('sm'));
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const titleId = useId();
  const [raw, setRaw] = useState(false);
  const metadata = JSON.stringify(availableMetadata(file), null, 2);
  const focusStyle = { outline: `${theme.spacing(0.25)} solid ${T.tealHover}`, outlineOffset: theme.spacing(0.25) };
  const viewButtonSx = selected => ({
    minHeight: theme.spacing(5.5), borderRadius: 8, textTransform: 'none',
    color: selected ? T.actionOnPrimary : T.textMuted,
    bgcolor: selected ? T.actionPrimary : T.mediaSheetBg,
    '&:hover': { color: selected ? T.actionOnPrimary : T.text,
      bgcolor: selected ? T.actionPrimaryHover : T.mediaSheetBg },
    '&.Mui-focusVisible': focusStyle,
  });
  const iconButtonSx = {
    color: T.textMuted, bgcolor: T.mediaSheetBg, width: theme.spacing(5.5), height: theme.spacing(5.5),
    '&:hover': { color: T.text, bgcolor: T.mediaSheetBg },
    '&.Mui-focusVisible': focusStyle,
  };

  const copyMetadata = async () => {
    const result = await CommonServices.handleCopy(metadata);
    if (result.success) notify.success('Metadata copied.');
    else notify.error('Could not copy metadata.');
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md" aria-labelledby={titleId}
      TransitionComponent={mobile ? SlideUp : undefined}
      transitionDuration={reduceMotion ? 0 : undefined}
      sx={{ zIndex: 1402, '& .MuiDialog-container': { alignItems: { xs: 'flex-end', sm: 'center' } } }}
      PaperProps={{ sx: {
        bgcolor: T.mediaSheetBg, backgroundImage: 'none', color: T.text, maxHeight: '90dvh', m: { xs: 0, sm: 4 },
        width: { xs: '100%', sm: `calc(100% - ${theme.spacing(8)})` },
        borderRadius: { xs: `${theme.spacing(2)} ${theme.spacing(2)} 0 0`, sm: 2 },
        pb: { xs: 'env(safe-area-inset-bottom)', sm: 0 },
      } }}>
      <DialogTitle component="div" id={`${titleId}-header`} sx={{ display: 'grid', alignItems: 'center', gap: 1,
        gridTemplateColumns: { xs: 'minmax(0, 1fr) auto', sm: 'minmax(0, 1fr) auto auto' } }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography id={titleId} component="h2" variant="h6">Media info</Typography>
          <Typography variant="caption" component="div" sx={{ color: T.textMuted, overflowWrap: 'anywhere' }}>
            {file?.general?.fileName}
          </Typography>
        </Box>
        <IconButton aria-label="Close media info" onClick={onClose}
          sx={{ ...iconButtonSx, gridColumn: { xs: 2, sm: 3 }, gridRow: 1, alignSelf: 'start' }}><CloseIcon /></IconButton>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1,
          gridColumn: { xs: '1 / -1', sm: 2 }, gridRow: { xs: 2, sm: 1 } }}>
          <Box sx={{ display: 'flex', gap: 0.5, p: 0.5, borderRadius: 8, bgcolor: T.mediaSheetBg }}>
            <Button size="small" aria-pressed={!raw} onClick={() => setRaw(false)}
              sx={viewButtonSx(!raw)}>Specs</Button>
            <Button size="small" aria-pressed={raw} onClick={() => setRaw(true)}
              sx={viewButtonSx(raw)}>Raw</Button>
          </Box>
          <Tooltip title="Copy available metadata">
            <IconButton aria-label="Copy available metadata" onClick={copyMetadata} sx={iconButtonSx}><ContentCopyRoundedIcon /></IconButton>
          </Tooltip>
        </Box>
      </DialogTitle>
      <DialogContent dividers tabIndex={0} role="region" aria-label={raw ? 'Raw media metadata' : 'Media specifications'}
        sx={{ borderColor: alpha(T.text, 0.12),
          '&:focus-visible': { outline: `${theme.spacing(0.25)} solid ${T.teal}`, outlineOffset: `-${theme.spacing(0.25)}` } }}>
        {raw ? (
          <>
            <Typography variant="body2" sx={{ color: T.textMuted, mb: 1 }}>Available metadata as supplied to this screen.</Typography>
            <Box component="pre" sx={{ m: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: T.text }}>{metadata}</Box>
          </>
        ) : <MediaInfoDetails file={file} tokens={T} />}
      </DialogContent>
    </Dialog>
  );
}
