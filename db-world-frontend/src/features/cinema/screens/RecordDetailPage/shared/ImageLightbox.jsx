import React, { useId, useState } from 'react';
import { Box, IconButton, Typography, useMediaQuery, useTheme } from '@mui/material';
import { alpha } from '@mui/material/styles';
import CloseIcon from '@mui/icons-material/Close';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { tmdbImg } from '../../../api/cinemaApi';
import SheetDialog from '@shared/components/SheetDialog';
import { useT } from '@shared/theme/ThemeContext';

export default function ImageLightbox({ images, startIndex, type = 'Image', onClose }) {
  const [idx, setIdx] = useState(startIndex ?? 0);
  const [failedPath, setFailedPath] = useState(null);
  const titleId = useId();
  const T = useT();
  const theme = useTheme();
  const mobile = useMediaQuery(theme.breakpoints.down('sm'));
  const img = images[idx];
  if (!img) return null;

  const prev = () => setIdx((i) => (i - 1 + images.length) % images.length);
  const next = () => setIdx((i) => (i + 1) % images.length);
  const handleKey = (event) => {
    if (images.length < 2) return;
    if (event.key === 'ArrowLeft') { event.preventDefault(); prev(); }
    if (event.key === 'ArrowRight') { event.preventDefault(); next(); }
  };

  return (
    <SheetDialog
      open
      onClose={onClose}
      fullScreen={mobile}
      asSheet={false}
      maxWidth="xl"
      fullWidth
      aria-labelledby={titleId}
      onKeyDown={handleKey}
      PaperProps={{ sx: {
        bgcolor: T.bg, color: T.text, overflow: 'hidden',
        height: { xs: '100%', sm: '90dvh' }, maxHeight: { xs: '100%', sm: '90dvh' },
      } }}
      contentSx={{ flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', px: 1.5, pt: 'env(safe-area-inset-top)' }}>
        <Typography id={titleId} sx={{ flex: 1, fontWeight: 700, pl: 0.5 }}>{type} {idx + 1} of {images.length}</Typography>
        <IconButton aria-label="Close image viewer" onClick={onClose} sx={{ color: 'inherit', width: 44, height: 44 }}>
          <CloseIcon />
        </IconButton>
      </Box>
      <Box sx={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {failedPath === img.filePath ? (
          <Typography role="status" sx={{ color: alpha(T.text, 0.75), textAlign: 'center', px: 7 }}>
            This image could not be loaded.
          </Typography>
        ) : (
          <Box component="img" key={img.filePath} src={tmdbImg(img.filePath, 'w1280')}
            alt={`${type} ${idx + 1}`} onError={(event) => {
              if (!event.currentTarget.dataset.fallback) {
                event.currentTarget.dataset.fallback = 'true';
                event.currentTarget.src = tmdbImg(img.filePath, 'original');
              } else setFailedPath(img.filePath);
            }}
            sx={{ maxWidth: '100%', maxHeight: '100%', width: 'auto', height: 'auto', objectFit: 'contain' }} />
        )}
        {images.length > 1 && (
          <>
            <IconButton aria-label="Previous image" onClick={prev}
              sx={{ position: 'absolute', left: 8, bgcolor: alpha(T.bg, 0.8), color: T.text, width: 44, height: 44 }}>
              <ChevronLeftIcon />
            </IconButton>
            <IconButton aria-label="Next image" onClick={next}
              sx={{ position: 'absolute', right: 8, bgcolor: alpha(T.bg, 0.8), color: T.text, width: 44, height: 44 }}>
              <ChevronRightIcon />
            </IconButton>
          </>
        )}
      </Box>
      <Box sx={{ px: 2, py: 1.5, pb: 'max(12px, env(safe-area-inset-bottom))', display: 'flex', justifyContent: 'space-between' }}>
        <Typography variant="caption" sx={{ color: alpha(T.text, 0.7) }}>
          {img.width && img.height ? `${img.width} × ${img.height}` : type}
        </Typography>
        <Typography variant="caption" sx={{ color: alpha(T.text, 0.7) }}>{idx + 1} / {images.length}</Typography>
      </Box>
    </SheetDialog>
  );
}
