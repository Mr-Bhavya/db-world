import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Alert, Box, Breadcrumbs, Button, DialogActions, DialogContent, DialogTitle,
  IconButton, InputAdornment, Link, List, ListItemButton, Menu, MenuItem, Popover,
  Skeleton, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
  useMediaQuery, useTheme,
} from '@mui/material';
import {
  Check, CheckBox, CheckBoxOutlineBlank, ChevronRight, Close, Folder,
  FolderOpen, HomeOutlined, InsertDriveFile, NavigateNext, Search, Sort,
} from '@mui/icons-material';
import SheetDialog from '@shared/components/SheetDialog';
import NativeStatusBarScrim from '@platform/android/NativeStatusBarScrim';
import { useT } from '@shared/theme';
import { useFileBrowser } from '../hooks/useFileBrowser';
import { formatSize } from '../utils/format';

const SAFE_TOP = 'var(--db-safe-area-inset-top, env(safe-area-inset-top, 0px))';
const SAFE_BOTTOM = 'var(--db-safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))';
const SORT_OPTIONS = [
  { value: 'name', label: 'Name' },
  { value: 'size', label: 'Largest first' },
];

export default function FileBrowserDialog({
  open,
  onClose,
  onSelect,
  title = 'Browse Server Files',
  folderMode = false,
  allowMultiple = false,
}) {
  const T = useT();
  const theme = useTheme();
  const accent = theme.palette.mode === 'dark' ? T.teal : T.actionPrimary;
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const titleId = useId();
  const [root, setRoot] = useState('temp');
  const [subPath, setSubPath] = useState('');
  const [selected, setSelected] = useState(null);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('name');
  const [sortAnchor, setSortAnchor] = useState(null);
  const [selectionAnchor, setSelectionAnchor] = useState(null);
  const { data: items = [], isLoading, error, refetch } = useFileBrowser(open ? root : null, subPath);

  const crumbs = useMemo(() => subPath.split('/').filter(Boolean), [subPath]);
  const visibleItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return items.filter((item) => item.name.toLocaleLowerCase().includes(query)).sort((a, b) => {
      if (a.directory !== b.directory) return a.directory ? -1 : 1;
      if (sort === 'size' && !a.directory) {
        const bySize = (Number(b.size) || 0) - (Number(a.size) || 0);
        if (bySize) return bySize;
      }
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
  }, [items, search, sort]);
  const visibleFiles = visibleItems.filter((item) => !item.directory);
  const selectedPaths = useMemo(() => new Set(selectedFiles.map((item) => item.path)), [selectedFiles]);
  const allVisibleSelected = visibleFiles.length > 0 && visibleFiles.every((item) => selectedPaths.has(item.path));

  useEffect(() => {
    if (!open) {
      setRoot('temp');
      setSubPath('');
      setSelected(null);
      setSelectedFiles([]);
      setSearch('');
      setSort('name');
      setSortAnchor(null);
      setSelectionAnchor(null);
    }
  }, [open]);

  const moveTo = (path) => {
    setSubPath(path);
    setSearch('');
    setSelected(null);
  };

  const handleRootChange = (_, value) => {
    if (!value || value === root) return;
    setRoot(value);
    moveTo('');
  };

  const toggleFile = (item) => {
    setSelectedFiles((current) => current.some((file) => file.path === item.path)
      ? current.filter((file) => file.path !== item.path)
      : [...current, item]);
  };

  const toggleVisibleFiles = () => {
    setSelectedFiles((current) => {
      const visiblePaths = new Set(visibleFiles.map((item) => item.path));
      if (allVisibleSelected) return current.filter((file) => !visiblePaths.has(file.path));
      const existing = new Set(current.map((file) => file.path));
      return [...current, ...visibleFiles.filter((file) => !existing.has(file.path))];
    });
  };

  const handleConfirmFile = () => {
    if (allowMultiple) {
      if (!selectedFiles.length) return;
      onSelect({ items: selectedFiles, files: selectedFiles, root, subPath, directory: false });
    } else {
      if (!selected) return;
      onSelect({ ...selected, root, subPath: subPath.replace(/\/[^/]+$/, '') });
    }
    onClose();
  };

  const handleSelectFolder = () => {
    const name = crumbs.at(-1) || root;
    onSelect({ path: name, name, directory: true, root, subPath });
    onClose();
  };

  const buttonSx = {
    textTransform: 'none',
    fontWeight: 700,
    minHeight: 44,
    boxShadow: 'none',
  };

  return (
    <SheetDialog
      open={open}
      onClose={onClose}
      aria-labelledby={titleId}
      maxWidth="md"
      fullWidth
      fullScreen={isMobile}
      contentSx={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1, overflow: 'hidden' }}
      PaperProps={{ sx: {
        bgcolor: T.main,
        backgroundImage: 'none',
        height: { xs: '100dvh', sm: 'min(80dvh, 52rem)' },
        borderRadius: { xs: 0, sm: 3 },
        overflow: 'hidden',
      } }}
    >
      {isMobile && <NativeStatusBarScrim tint={T.main} zIndex={1400} />}
      <DialogTitle sx={{
        flexShrink: 0, px: { xs: 2, sm: 3 }, pb: 1.5,
        pt: { xs: `calc(${SAFE_TOP} + ${theme.spacing(1.5)})`, sm: 2 },
        borderBottom: `1px solid ${T.border}`,
      }}>
        <Stack direction="row" alignItems="center" spacing={1}>
          <Folder sx={{ color: T.teal, flexShrink: 0 }} />
          <Typography id={titleId} component="span" variant="h6" fontWeight={800} sx={{ flex: 1, minWidth: 0 }}>
            {title}
          </Typography>
          <Tooltip title="Close">
            <IconButton aria-label="Close file browser" onClick={onClose} sx={{ color: T.textMuted, minWidth: 44, minHeight: 44 }}>
              <Close />
            </IconButton>
          </Tooltip>
        </Stack>
      </DialogTitle>

      <Box sx={{ flexShrink: 0, px: { xs: 2, sm: 3 }, pt: 1.5, pb: 1, bgcolor: T.main }}>
        <Stack direction="row" spacing={1} alignItems="center">
          <ToggleButtonGroup
            size="small"
            value={root}
            exclusive
            onChange={handleRootChange}
            aria-label="Server storage"
            sx={{ flexShrink: 0, '& .MuiToggleButton-root': {
              color: T.textMuted, textTransform: 'none', fontWeight: 700, minHeight: 44,
              '&.Mui-selected': { color: accent, bgcolor: T.tealBg },
            } }}
          >
            <ToggleButton value="temp">Temp</ToggleButton>
            <ToggleButton value="stream">Stream</ToggleButton>
          </ToggleButtonGroup>
          <Breadcrumbs
            aria-label="Current folder"
            separator={<NavigateNext fontSize="small" />}
            maxItems={3}
            sx={{ minWidth: 0, overflow: 'hidden', '& ol': { flexWrap: 'nowrap' } }}
          >
            <IconButton aria-label="Go to storage root" onClick={() => moveTo('')}
              sx={{ color: accent, minWidth: 44, minHeight: 44 }}>
              <HomeOutlined fontSize="small" />
            </IconButton>
            {crumbs.map((crumb, index) => (
              <Link key={`${crumb}-${index}`} component="button" type="button" underline="hover"
                onClick={() => moveTo(crumbs.slice(0, index + 1).join('/'))}
                aria-current={index === crumbs.length - 1 ? 'location' : undefined}
                sx={{ color: index === crumbs.length - 1 ? T.text : accent,
                  display: 'block', maxWidth: { xs: '8rem', sm: '16rem' }, overflow: 'hidden',
                  textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {crumb}
              </Link>
            ))}
          </Breadcrumbs>
        </Stack>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 1.5 }}>
          <TextField
            size="small"
            fullWidth
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search this folder"
            inputProps={{ 'aria-label': 'Search this folder' }}
            InputProps={{
              startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment>,
              endAdornment: search ? <InputAdornment position="end">
                <IconButton aria-label="Clear search" size="small" onClick={() => setSearch('')}
                  sx={{ minWidth: 44, minHeight: 44 }}><Close fontSize="small" /></IconButton>
              </InputAdornment> : null,
            }}
            sx={{ '& .MuiOutlinedInput-root': { bgcolor: T.inputBg, color: T.text } }}
          />
          <Tooltip title="Sort files">
            <IconButton aria-label="Sort files" aria-haspopup="menu" aria-expanded={Boolean(sortAnchor)}
              onClick={(event) => setSortAnchor(event.currentTarget)} sx={{ color: T.textMuted, minWidth: 44, minHeight: 44 }}>
              <Sort />
            </IconButton>
          </Tooltip>
          <Menu anchorEl={sortAnchor} open={Boolean(sortAnchor)} onClose={() => setSortAnchor(null)}>
            {SORT_OPTIONS.map((option) => (
              <MenuItem key={option.value} selected={sort === option.value}
                onClick={() => { setSort(option.value); setSortAnchor(null); }}>
                {option.label}
              </MenuItem>
            ))}
          </Menu>
        </Stack>
        {allowMultiple && (
          <Button size="small" onClick={toggleVisibleFiles} disabled={!visibleFiles.length || isLoading || !!error}
            startIcon={allVisibleSelected ? <CheckBox /> : <CheckBoxOutlineBlank />}
            sx={{ mt: 0.5, minHeight: 44, color: accent, textTransform: 'none' }}>
            {allVisibleSelected ? 'Clear visible files' : 'Select visible files'}
          </Button>
        )}
      </Box>

      <DialogContent sx={{ flex: 1, minHeight: 0, overflowY: 'auto', p: 0, bgcolor: T.main }}>
        {isLoading ? (
          <Stack spacing={1} sx={{ px: 2, py: 1 }} aria-busy="true" aria-label="Loading folder">
            {[0, 1, 2, 3].map((item) => <Skeleton key={item} variant="rounded" height={52} />)}
          </Stack>
        ) : error ? (
          <Alert severity="error" sx={{ m: 2 }} action={
            <Button color="inherit" onClick={() => refetch()}>Retry</Button>
          }>
            {error?.response?.data?.message || error?.message || 'Failed to list files'}
          </Alert>
        ) : visibleItems.length === 0 ? (
          <Stack alignItems="center" justifyContent="center" spacing={1} sx={{ py: 8, px: 2, color: T.textMuted }}>
            <FolderOpen fontSize="large" />
            <Typography fontWeight={700} color={T.text}>
              {search ? 'No matching items' : 'This folder is empty'}
            </Typography>
            {search && <Button onClick={() => setSearch('')} sx={{ color: accent }}>Clear search</Button>}
          </Stack>
        ) : (
          <List disablePadding aria-label="Folder contents">
            {visibleItems.map((item) => {
              const isSelected = allowMultiple ? selectedPaths.has(item.path) : selected?.path === item.path;
              return (
                <ListItemButton
                  key={item.path}
                  role={item.directory ? 'button' : allowMultiple ? 'checkbox' : 'button'}
                  aria-checked={!item.directory && allowMultiple ? isSelected : undefined}
                  aria-pressed={!item.directory && !allowMultiple ? isSelected : undefined}
                  aria-label={item.directory ? `Open folder ${item.name}` : item.name}
                  selected={!item.directory && isSelected}
                  onClick={() => item.directory
                    ? moveTo(subPath ? `${subPath}/${item.name}` : item.name)
                    : allowMultiple ? toggleFile(item) : setSelected(item)}
                  sx={{
                    mx: { xs: 1, sm: 2 }, px: 1, py: 1.15, gap: 1.5, borderRadius: 2,
                    color: T.text, transition: theme.transitions.create('background-color'),
                    '&:hover': { bgcolor: T.hoverBg },
                    '&.Mui-selected, &.Mui-selected:hover': { bgcolor: T.tealBg },
                    '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
                  }}
                >
                  {item.directory ? <Folder sx={{ color: T.teal, flexShrink: 0 }} />
                    : allowMultiple ? (isSelected ? <CheckBox sx={{ color: accent }} /> : <CheckBoxOutlineBlank sx={{ color: T.textMuted }} />)
                      : <InsertDriveFile sx={{ color: T.textMuted }} />}
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2" fontWeight={isSelected ? 700 : 500} sx={{ overflowWrap: 'anywhere' }}>
                      {item.name}
                    </Typography>
                    {!item.directory && (item.extension || item.size != null) && (
                      <Typography variant="caption" sx={{ color: T.textMuted }}>
                        {[item.extension?.toUpperCase(), formatSize(item.size)].filter(Boolean).join(' | ')}
                      </Typography>
                    )}
                  </Box>
                  {item.directory ? <ChevronRight sx={{ color: T.textMuted }} />
                    : !allowMultiple && isSelected ? <Check sx={{ color: accent }} /> : null}
                </ListItemButton>
              );
            })}
          </List>
        )}
      </DialogContent>

      <DialogActions sx={{
        display: 'block', flexShrink: 0, px: { xs: 2, sm: 3 }, pt: 1.5,
        pb: { xs: `calc(${SAFE_BOTTOM} + ${theme.spacing(1.5)})`, sm: 2 },
        borderTop: `1px solid ${T.border}`, bgcolor: T.main,
      }}>
        {allowMultiple && selectedFiles.length > 0 && (
          <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
            <Button size="small" onClick={(event) => setSelectionAnchor(event.currentTarget)}
              aria-haspopup="dialog" aria-expanded={Boolean(selectionAnchor) && selectedFiles.length > 0}
              sx={{ color: accent, textTransform: 'none' }}>
              {selectedFiles.length} file{selectedFiles.length === 1 ? '' : 's'} selected
            </Button>
            <Button size="small" onClick={() => { setSelectedFiles([]); setSelectionAnchor(null); }}
              sx={{ color: T.textMuted, textTransform: 'none' }}>Clear all</Button>
          </Stack>
        )}
        <Popover
          open={Boolean(selectionAnchor) && selectedFiles.length > 0}
          anchorEl={selectionAnchor}
          onClose={() => setSelectionAnchor(null)}
          anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
          transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
          slotProps={{ paper: { role: 'dialog', 'aria-label': 'Selected files', sx: {
            bgcolor: T.main, color: T.text, width: 'min(24rem, 90vw)', maxHeight: '40vh', p: 1,
          } } }}
        >
          <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ pl: 1 }}>
            <Typography variant="subtitle2">Selected files</Typography>
            <IconButton aria-label="Close selected files" onClick={() => setSelectionAnchor(null)}
              sx={{ minWidth: 44, minHeight: 44 }}>
              <Close fontSize="small" />
            </IconButton>
          </Stack>
          {selectedFiles.map((file) => (
            <Stack key={file.path} direction="row" alignItems="center" sx={{ px: 1 }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" noWrap>{file.name}</Typography>
                <Typography variant="caption" noWrap sx={{ display: 'block', color: T.textMuted }}>{file.path}</Typography>
              </Box>
              <IconButton aria-label={`Deselect ${file.name}`} onClick={() => {
                toggleFile(file);
                if (selectedFiles.length === 1) setSelectionAnchor(null);
              }}
                sx={{ minWidth: 44, minHeight: 44 }}>
                <Close fontSize="small" />
              </IconButton>
            </Stack>
          ))}
        </Popover>
        <Stack direction="row" spacing={1} justifyContent="flex-end">
          {folderMode && (
            <Button variant="outlined" onClick={handleSelectFolder}
              disabled={allowMultiple && selectedFiles.length > 0}
              startIcon={<FolderOpen />}
              sx={{ ...buttonSx, flex: { xs: 1, sm: 'none' }, color: accent, borderColor: T.borderHover }}>
              Use folder
            </Button>
          )}
          {(!folderMode || allowMultiple || selected) && (
            <Button variant="contained" onClick={handleConfirmFile}
              disabled={allowMultiple ? !selectedFiles.length : !selected}
              sx={{ ...buttonSx, flex: { xs: 1, sm: 'none' },
                bgcolor: T.actionPrimary, color: T.actionOnPrimary,
                '&:hover': { bgcolor: T.actionPrimaryHover } }}>
              {allowMultiple && selectedFiles.length ? `Use ${selectedFiles.length} file${selectedFiles.length === 1 ? '' : 's'}` : 'Use file'}
            </Button>
          )}
        </Stack>
      </DialogActions>
    </SheetDialog>
  );
}
