import React, { useState } from 'react';
import {
  Avatar, Box, Button, CircularProgress, Divider, IconButton,
  Paper, Rating, TextField, Tooltip, Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { motion } from 'framer-motion';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import RateReviewRounded from '@mui/icons-material/RateReviewRounded';
import PublicRounded from '@mui/icons-material/PublicRounded';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notify } from '@shared/notify';
import { useT } from '@shared/theme/ThemeContext';
import { useRequireAuth } from '@features/auth/useRequireAuth';
import {
  fetchUserReviews, fetchMyReview, upsertReview, deleteReview,
} from '../../../api/cinemaApi';
import SectionHeading from '../shared/SectionHeading';
import { formatDate } from '../helpers';

function UserReviewCard({ review, T }) {
  const initials = (review.username ?? '?').slice(0, 2).toUpperCase();
  return (
    <Paper sx={{ minWidth: 0, bgcolor: alpha(T.text, 0.035), border: `1px solid ${alpha(T.text, 0.075)}`, borderRadius: { xs: 2, md: 2.5 }, p: { xs: 1.75, md: 2.25 }, mb: 1.5, backgroundImage: "none" }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.25 }}>
        <Avatar sx={{ width: 36, height: 36, bgcolor: alpha(T.teal, 0.3), fontSize: '0.8rem', fontWeight: 700, color: T.teal }}>
          {initials}
        </Avatar>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="body2" sx={{ color: T.text, fontWeight: 600, overflowWrap: 'anywhere' }}>{review.username}</Typography>
          {review.createdAt && <Typography variant="caption" sx={{ color: T.textFaint }}>{formatDate(review.createdAt)}</Typography>}
        </Box>
        {review.rating != null && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <Rating value={review.rating / 2} precision={0.5} readOnly size="small" sx={{ color: '#ff9800' }} />
            <Typography variant="caption" sx={{ color: T.textMuted }}>{review.rating}/10</Typography>
          </Box>
        )}
      </Box>
      {review.content && (
        <Typography variant="body2" sx={{
          color: T.textMuted, lineHeight: 1.72, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap',
          p: 1.5, borderRadius: 1.5,
          bgcolor: alpha(T.text, 0.025),
          border: `1px solid ${alpha(T.text, 0.07)}`,
        }}>
          {review.content}
        </Typography>
      )}
    </Paper>
  );
}

function TmdbReviewCard({ review, T }) {
  const [expanded, setExpanded] = useState(false);
  const content = review.content ?? '';
  const isLong = content.length > 400;

  return (
    <Paper sx={{ minWidth: 0, bgcolor: alpha(T.text, 0.035), border: `1px solid ${alpha(T.text, 0.075)}`, borderRadius: { xs: 2, md: 2.5 }, p: { xs: 1.75, md: 2.25 }, mb: 1.5, backgroundImage: "none" }}>
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, mb: 1.25 }}>
        <Avatar sx={{ width: 36, height: 36, bgcolor: alpha(T.text, 0.08), fontSize: '0.8rem', color: T.textMuted }}>
          {(review.author ?? '?').slice(0, 2).toUpperCase()}
        </Avatar>
        <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          <Typography variant="body2" sx={{ color: T.text, fontWeight: 600, overflowWrap: 'anywhere' }}>{review.author}</Typography>
          {review.authorDetails?.username && review.authorDetails.username !== review.author && (
            <Typography variant="caption" sx={{ color: T.textFaint }}>@{review.authorDetails.username}</Typography>
          )}
        </Box>
        {review.authorDetails?.rating != null && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <Rating value={review.authorDetails.rating / 2} precision={0.5} readOnly size="small" sx={{ color: '#ff9800' }} />
            <Typography variant="caption" sx={{ color: T.textMuted }}>{review.authorDetails.rating}/10</Typography>
          </Box>
        )}
      </Box>
      <Typography
        variant="body2"
        sx={{
          color: T.textMuted, lineHeight: 1.72, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap',
          p: 1.5, borderRadius: 1.5,
          bgcolor: alpha(T.text, 0.025),
          border: `1px solid ${alpha(T.text, 0.07)}`,
          ...(!expanded && isLong ? { display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' } : {}),
        }}
      >
        {content}
      </Typography>
      {isLong && (
        <Button size="small" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} sx={{ color: T.teal, mt: 0.5, minHeight: 44, px: 0, minWidth: 0, textTransform: 'none', fontSize: '0.78rem' }}>
          {expanded ? 'Show less' : 'Show more'}
        </Button>
      )}
    </Paper>
  );
}

export default function ReviewsSection({ record, recordId }) {
  const T = useT();
  const { requireAuth, isAuthenticated } = useRequireAuth();
  const qc = useQueryClient();

  const [reviewRating, setReviewRating] = useState(0);
  const [reviewContent, setReviewContent] = useState('');
  const [editMode, setEditMode] = useState(false);

  const { data: userReviews = [], isLoading: reviewsLoading } = useQuery({
    queryKey: ['userReviews', recordId],
    queryFn: () => fetchUserReviews(recordId),
    staleTime: 2 * 60 * 1000,
  });

  // `enabled` on the auth state, not just the id. /reviews/mine is authenticated, so
  // for a signed-out visitor this fired a request that could only ever come back 401
  // — one guaranteed failure per record page view, on the browse surface that is now
  // open to everyone. Surfaced by Meta's crawler filling the access log with them.
  const { data: myReview } = useQuery({
    queryKey: ['myReview', recordId],
    queryFn: () => fetchMyReview(recordId),
    enabled: Boolean(recordId) && isAuthenticated,
    staleTime: 2 * 60 * 1000,
  });

  const upsertMutation = useMutation({
    mutationFn: ({ rating, content }) => upsertReview(recordId, rating, content),
    onSuccess: () => {
      notify.success('Review submitted.');
      qc.invalidateQueries(['userReviews', recordId]);
      qc.invalidateQueries(['myReview', recordId]);
      setReviewContent(''); setReviewRating(0); setEditMode(false);
    },
    onError: () => notify.error('Failed to submit review.'),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteReview(recordId),
    onSuccess: () => {
      notify.success('Review deleted.');
      qc.invalidateQueries(['userReviews', recordId]);
      qc.invalidateQueries(['myReview', recordId]);
    },
    onError: () => notify.error('Failed to delete review.'),
  });

  const handleSubmit = () => {
    if (!reviewRating) { notify.warning('Please select a rating.'); return; }
    upsertMutation.mutate({ rating: reviewRating, content: reviewContent });
  };

  const handleEdit = () => {
    setReviewRating(myReview?.rating ?? 0);
    setReviewContent(myReview?.content ?? '');
    setEditMode(true);
  };

  const tmdbReviews = record?.tmdb?.reviews ?? [];
  const otherReviews = userReviews.filter((r) => r.id !== myReview?.id);

  const fieldSx = {
    '& .MuiOutlinedInput-root': {
      bgcolor: T.inputBg ?? alpha(T.text, 0.04),
      color: T.text,
      '& fieldset': { borderColor: alpha(T.text, 0.15) },
      '&:hover fieldset': { borderColor: alpha(T.text, 0.3) },
      '&.Mui-focused fieldset': { borderColor: T.teal },
    },
    '& .MuiInputBase-input::placeholder': { color: T.textFaint },
  };

  return (
    <Box
      component={motion.div}
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.1 }}
      transition={{ duration: 0.4 }}
      sx={{ py: 3 }}
    >
      <SectionHeading icon={RateReviewRounded} eyebrow={isAuthenticated ? 'Your perspective' : 'Sign in to participate'}>
        Your Review
      </SectionHeading>

      {myReview && !editMode ? (
        <Paper sx={{ bgcolor: T.glass, border: `1px solid ${alpha(T.teal, 0.3)}`, borderRadius: 2, p: 2, mb: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Rating value={myReview.rating / 2} precision={0.5} readOnly size="small" sx={{ color: '#ff9800' }} />
              <Typography variant="body2" sx={{ color: T.textMuted }}>{myReview.rating}/10</Typography>
            </Box>
            <Box sx={{ display: 'flex', gap: 0.5 }}>
              <Tooltip title="Edit">
                <IconButton size="small" onClick={handleEdit} sx={{ color: T.teal }}><EditIcon sx={{ fontSize: 18 }} /></IconButton>
              </Tooltip>
              <Tooltip title="Delete">
                <IconButton size="small" onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending} sx={{ color: '#f44336' }}>
                  {deleteMutation.isPending ? <CircularProgress size={16} color="inherit" /> : <DeleteIcon sx={{ fontSize: 18 }} />}
                </IconButton>
              </Tooltip>
            </Box>
          </Box>
          {myReview.content && <Typography variant="body2" sx={{ color: T.textMuted, lineHeight: 1.7, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{myReview.content}</Typography>}
        </Paper>
      ) : (
        <Paper sx={{ bgcolor: T.glass, border: `1px solid ${alpha(T.text, 0.1)}`, borderRadius: 2, p: 2, mb: 3 }}>
          <Typography variant="body2" sx={{ color: T.textMuted, mb: 1.5 }}>{editMode ? 'Update your review' : 'Write a review'}</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2 }}>
            <Typography variant="body2" sx={{ color: T.textFaint, minWidth: 60 }}>Rating</Typography>
            <Rating value={reviewRating / 2} precision={0.5} onChange={(_, val) => setReviewRating(Math.round((val ?? 0) * 2))} sx={{ color: '#ff9800' }} />
            <Typography variant="body2" sx={{ color: T.textMuted }}>{reviewRating > 0 ? `${reviewRating}/10` : ''}</Typography>
          </Box>
          <TextField
            fullWidth multiline rows={3}
            placeholder="Share your thoughts (optional)"
            value={reviewContent}
            onChange={(e) => setReviewContent(e.target.value)}
            sx={{ mb: 2, ...fieldSx }}
          />
          <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 1 }}>
            <Button
              variant="contained"
              onClick={requireAuth(handleSubmit, 'Sign in to write a review')}
              disabled={upsertMutation.isPending}
              startIcon={upsertMutation.isPending ? <CircularProgress size={16} color="inherit" /> : null}
              sx={{
                minHeight: 44,
                width: { xs: '100%', sm: 'auto' },
                bgcolor: T.teal,
                '&:hover': { bgcolor: T.tealHover ?? T.teal },
                textTransform: 'none',
                fontWeight: 700,
              }}
            >
              {editMode ? 'Update' : 'Submit'}
            </Button>
            {editMode && (
              <Button variant="text" onClick={() => { setEditMode(false); setReviewContent(''); setReviewRating(0); }} sx={{ color: T.textFaint, textTransform: 'none' }}>
                Cancel
              </Button>
            )}
          </Box>
        </Paper>
      )}

      {reviewsLoading ? (
        <CircularProgress size={24} sx={{ color: T.teal, display: 'block', mb: 3 }} />
      ) : otherReviews.length > 0 ? (
        <>
          <SectionHeading icon={RateReviewRounded} eyebrow="Community">All Reviews ({otherReviews.length})</SectionHeading>
          {/*
            Two columns from xl, where the page measure reaches 1560 and a single column of
            review cards runs a line of italic body text to roughly 205 characters. A grid
            rather than a prose cap on the card: the cards are self-contained, so splitting them
            USES the width instead of leaving a dead column beside them, and halves the line
            length as a side effect.

            `columnGap` only. Each card already carries `mb: 1.5`, which is the row rhythm; a
            `rowGap` on top of it would double the spacing.

            `alignItems: start` so a two-line review keeps its own height instead of being
            stretched to match a twenty-line one beside it.
          */}
          <Box sx={{
            display: 'grid',
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', xl: 'repeat(2, minmax(0, 1fr))' },
            columnGap: 2,
            alignItems: 'start',
          }}>
            {otherReviews.map((r) => <UserReviewCard key={r.id} review={r} T={T} />)}
          </Box>
        </>
      ) : null}

      {tmdbReviews.length > 0 && (
        <>
          <Divider sx={{ borderColor: alpha(T.text, 0.08), my: 3 }} />
          <SectionHeading icon={PublicRounded} eyebrow="External perspectives">TMDB Reviews ({tmdbReviews.length})</SectionHeading>
          <Box sx={{
            display: 'grid',
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', xl: 'repeat(2, minmax(0, 1fr))' },
            columnGap: 2,
            alignItems: 'start',
          }}>
            {tmdbReviews.map((r) => <TmdbReviewCard key={r.id} review={r} T={T} />)}
          </Box>
        </>
      )}

      {!reviewsLoading && otherReviews.length === 0 && tmdbReviews.length === 0 && !myReview && (
        <Paper sx={{
          p: 2.5,
          textAlign: 'center',
          bgcolor: alpha(T.text, 0.025),
          border: `1px dashed ${alpha(T.text, 0.14)}`,
          borderRadius: 2,
          backgroundImage: 'none',
        }}>
          <Typography sx={{ color: T.text, fontWeight: 750 }}>No reviews yet</Typography>
          <Typography sx={{ color: T.textMuted, fontSize: '0.84rem', mt: 0.5 }}>
            Share a thoughtful rating to help the next viewer decide.
          </Typography>
        </Paper>
      )}
    </Box>
  );
}
