import { useQuery } from '@tanstack/react-query';
import { getJobReport } from '../services/ingestionApi';

export function useJobReport(jobId, open) {
  return useQuery({
    queryKey: ['ingestion-job-report', jobId],
    queryFn: async () => {
      const response = await getJobReport(jobId);
      const html = typeof response === 'string' ? response : response?.data;
      if (typeof html !== 'string') throw new Error('Invalid job report response');
      return html;
    },
    enabled: Boolean(open && jobId),
    retry: false,
    staleTime: 10_000,
  });
}

export function downloadJobReport(html, jobId) {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = `job-${jobId}.html`;
    document.body.appendChild(link);
    try {
      link.click();
    } finally {
      link.remove();
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
