import { PageHeader, EmptyState } from '../../components/Feedback.jsx';

export function PlannedPage({ item }) {
  return (
    <div className="page">
      <PageHeader title={item.label} />
      <div className="panel">
        <EmptyState icon="planned" title="Not built yet">
          {item.label} is scheduled for Phase {item.phase} of the development roadmap.
        </EmptyState>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="page">
      <PageHeader title="Page not found" />
      <div className="panel"><EmptyState icon="warning" title="This page does not exist">Use the menu on the left to open a page.</EmptyState></div>
    </div>
  );
}

/** Phase 18 (D-078): a page the signed-in member has no permission for. */
export function NoAccessPage() {
  return (
    <div className="page">
      <PageHeader title="No access" />
      <div className="panel"><EmptyState icon="lock" title="You don't have access to this page">Ask the admin to give you access in Settings → Members.</EmptyState></div>
    </div>
  );
}
