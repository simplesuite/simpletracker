import CollectionLayout from './desktop/CollectionLayout';
import NotesPage from './NotesPage';
import NoteDetailPage from './NoteDetailPage';

export default function NotesLayout() {
    return <CollectionLayout path="/notes" label="Note details" ListPage={NotesPage} DetailPage={NoteDetailPage} />;
}
