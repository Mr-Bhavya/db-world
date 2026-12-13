import { Box } from '@mui/material';
import { alpha } from '@mui/material/styles';

export default function NativeStatusBarScrim({ tint = '#000000', zIndex = 39 }) {
  return (
    <Box
      aria-hidden
      sx={{
        position: 'fixed',
        left: 0,
        right: 0,
        top: 0,
        height: 'var(--db-safe-area-inset-top, env(safe-area-inset-top, 0px))',
        zIndex,
        pointerEvents: 'none',
        bgcolor: alpha(tint, 0.28),
        backdropFilter: 'blur(12px) saturate(125%)',
        WebkitBackdropFilter: 'blur(12px) saturate(125%)',
      }}
    />
  );
}
