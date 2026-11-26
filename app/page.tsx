import { ErrorBoundary } from '@/components/ErrorBoundary';
import { MediCareApp } from '@/components/MediCareApp';

export default function HomePage() {
  return (
    <ErrorBoundary>
      <MediCareApp />
    </ErrorBoundary>
  );
}
