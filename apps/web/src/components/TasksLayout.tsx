import CollectionLayout from './desktop/CollectionLayout';
import TasksPage from './TasksPage';
import TaskDetailPage from './TaskDetailPage';

export default function TasksLayout() {
    return <CollectionLayout path="/tasks" label="Task details" ListPage={TasksPage} DetailPage={TaskDetailPage} />;
}
