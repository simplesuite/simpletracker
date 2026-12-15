import CollectionLayout from './desktop/CollectionLayout';
import ProjectsPage from './ProjectsPage';
import ProjectDetailPage from './ProjectDetailPage';

export default function ProjectsLayout() {
    return <CollectionLayout path="/projects" label="Project details" ListPage={ProjectsPage} DetailPage={ProjectDetailPage} />;
}
