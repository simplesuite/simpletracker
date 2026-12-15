import LinearProgress from '@mui/material/LinearProgress';
import { useDesktopLayout } from '../lib/useDesktopLayout';
import { DetailBackButton, detailPanelSx } from './desktop/DetailControls';
import SharingDetails from './desktop/SharingDetails';
import React, { useEffect, useLayoutEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import NoteDetailPage from './NoteDetailPage';
import TaskDetailPage from './TaskDetailPage';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemButton from '@mui/material/ListItemButton';
import Divider from '@mui/material/Divider';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import Collapse from '@mui/material/Collapse';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogActions from '@mui/material/DialogActions';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import InputAdornment from '@mui/material/InputAdornment';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import DeleteIcon from '@mui/icons-material/Delete';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import PersonRemoveIcon from '@mui/icons-material/PersonRemove';
import NotesIcon from '@mui/icons-material/Notes';
import ChecklistIcon from '@mui/icons-material/Checklist';
import PushPinIcon from '@mui/icons-material/PushPin';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import ShareIcon from '@mui/icons-material/Share';
import EditIcon from '@mui/icons-material/Edit';
import EditOffIcon from '@mui/icons-material/EditOff';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';
import AddIcon from '@mui/icons-material/Add';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import RepeatIcon from '@mui/icons-material/Repeat';
import Chip from '@mui/material/Chip';
import Grid from '@mui/material/Grid';
import { useProjectStore } from '@simpletracker/core';
import { useNoteStore } from '@simpletracker/core';
import { useTaskStore, recurringSpawnConfirmation } from '@simpletracker/core';
import { dialogPaperStyles, useGlobalStore } from '../store/globalStore';
import { validateProjectName } from '@simpletracker/core';
import { supabase } from '../lib/supabase';
import { useEntitlement } from '../lib/checkout';
import { searchUsers, getRecentlySharedWithUsers } from '@simpletracker/core';
import Avatar from '@mui/material/Avatar';
import ListItemAvatar from '@mui/material/ListItemAvatar';
import type { Task, ProjectShared } from '@simpletracker/core';

interface ProjectDetailPageProps {
    /** When provided, use this id instead of the route param (when hosted by another view). */
    id?: string;
    /** When provided, called instead of navigating to /projects (when hosted by another view). */
    onBack?: () => void;
}

type ProjectChild = { type: 'note' | 'task'; id: string };
type ProjectPageState = { editing?: boolean; projectChild?: ProjectChild };

export default function ProjectDetailPage({ id: idProp, onBack }: ProjectDetailPageProps = {}) {
    const desktop = useDesktopLayout();
    const params = useParams<{ id: string }>();
    const id = idProp ?? params.id;
    const navigate = useNavigate();
    const location = useLocation();
    const pageState = location.state as ProjectPageState | null;
    // Close the detail view: use the provided callback or navigate to the list.
    const closeDetail = useCallback(() => {
        if (onBack) {
            onBack();
        } else {
            navigate('/projects');
        }
    }, [onBack, navigate]);

    const theme = useTheme();
    const fullScreenDialog = useMediaQuery(theme.breakpoints.down('md'));

    const [dialogChild, setDialogChild] = useState<ProjectChild | null>(null);
    const routeChild = pageState?.projectChild;
    const openChild = routeChild ?? dialogChild;
    const showChildInPage = Boolean(openChild && !fullScreenDialog);

    const openProjectChild = (child: ProjectChild) => {
        if (fullScreenDialog) {
            window.history.pushState({ childOpen: true }, '');
            setDialogChild(child);
            return;
        }
        navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, {
            state: { ...pageState, projectChild: child },
        });
    };
    const openChildNote = (noteID: string) => openProjectChild({ type: 'note', id: noteID });
    const openChildTask = (taskID: string) => openProjectChild({ type: 'task', id: taskID });

    const closeChild = useCallback(() => {
        if (routeChild) navigate(-1);
        else window.history.back();
    }, [navigate, routeChild]);

    useEffect(() => {
        if (!dialogChild) return;
        const handlePop = () => setDialogChild(null);
        window.addEventListener('popstate', handlePop);
        return () => window.removeEventListener('popstate', handlePop);
    }, [dialogChild]);

    useLayoutEffect(() => {
        if (showChildInPage) window.scrollTo(0, 0);
    }, [showChildInPage]);

    const projects = useProjectStore((s) => s.projects);
    const loading = useProjectStore((s) => s.loading);
    const fetchProjects = useProjectStore((s) => s.fetchProjects);
    const updateProject = useProjectStore((s) => s.updateProject);
    const deleteProject = useProjectStore((s) => s.deleteProject);
    const shareProject = useProjectStore((s) => s.shareProject);
    const unshareProject = useProjectStore((s) => s.unshareProject);
    const getSharesForProject = useProjectStore((s) => s.getSharesForProject);
    const storeError = useProjectStore((s) => s.error);

    const notes = useNoteStore((s) => s.notes);
    const sharedNotes = useNoteStore((s) => s.sharedNotes);
    const archivedNotes = useNoteStore((s) => s.archivedNotes);
    const fetchArchivedNotes = useNoteStore((s) => s.fetchArchivedNotes);
    const createNote = useNoteStore((s) => s.createNote);
    const listItems = useNoteStore((s) => s.listItems);
    const fetchListItems = useNoteStore((s) => s.fetchListItems);
    const tasks = useTaskStore((s) => s.tasks);
    const createBlankTask = useTaskStore((s) => s.createBlankTask);
    const completeTask = useTaskStore((s) => s.completeTask);
    const reopenTask = useTaskStore((s) => s.reopenTask);
    const deleteTask = useTaskStore((s) => s.deleteTask);
    const currentUserID = useGlobalStore((s) => s.currentUser.recordID);
    const setSnackText = useGlobalStore((s) => s.setSnackBarText);
    const setSnackSev = useGlobalStore((s) => s.setSnackBarSeverity);
    const setSnackOpen = useGlobalStore((s) => s.setSnackBarOpen);
    const setSnackAction = useGlobalStore((s) => s.setSnackBarAction);

    const project = projects.find((p) => p.recordID === id);
    const isCreator = project?.creatorID === currentUserID;
    const { subscriptionState, loading: entitlementLoading } = useEntitlement();
    const hasPro = entitlementLoading || subscriptionState !== 'free';

    const handleCompleteTask = async (taskId: string) => {
        const task = tasks.find((t) => t.recordID === taskId);
        const { success, spawnedTask } = await completeTask(taskId);
        if (success) {
            setSnackSev('success');
            setSnackText(
                spawnedTask
                    ? `"${task?.title || 'Task'}" completed — ${recurringSpawnConfirmation(spawnedTask.dueDate)}`
                    : `"${task?.title || 'Task'}" completed`
            );
            setSnackAction(() => { reopenTask(taskId); });
            setSnackOpen(true);
        }
    };

    // Track whether we've attempted to fetch projects
    const [hasFetched, setHasFetched] = useState(false);

    // Fetch projects if the project isn't found in the store (e.g. page refresh)
    useEffect(() => {
        if (!project && !hasFetched) {
            fetchProjects().then(() => setHasFetched(true));
        }
    }, [project, hasFetched, fetchProjects]);

    // Local state
    const [name, setName] = useState(project?.name || '');
    const [description, setDescription] = useState(project?.description || '');
    const [nameError, setNameError] = useState('');
    const [shareEmail, setShareEmail] = useState('');
    const [shares, setShares] = useState<(ProjectShared & { fullName?: string; email?: string })[]>(() => {
        try {
            const raw = localStorage.getItem(`cachedProjectShares_${id}`);
            if (raw) return JSON.parse(raw);
        } catch { /* ignore */ }
        return [];
    });
    const [sharesLoading, setSharesLoading] = useState(false);
    const [searchResults, setSearchResults] = useState<{ recordID: string; fullName: string; email: string }[]>([]);
    const [searchLoading, setSearchLoading] = useState(false);
    const [pendingShareUser, setPendingShareUser] = useState<{ recordID: string; fullName: string; email: string } | null>(null);
    const [recentUsers, setRecentUsers] = useState<{ recordID: string; fullName: string; email: string }[]>([]);
    const [error, setError] = useState('');
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [menuAnchorEl, setMenuAnchorEl] = useState<null | HTMLElement>(null);
    const menuOpen = Boolean(menuAnchorEl);
    const [shareDialogOpen, setShareDialogOpen] = useState(false);
    const [completedExpanded, setCompletedExpanded] = useState(false);
    const [completedMenuAnchor, setCompletedMenuAnchor] = useState<null | HTMLElement>(null);
    const [deleteCompletedDialogOpen, setDeleteCompletedDialogOpen] = useState(false);
    const [deletingCompleted, setDeletingCompleted] = useState(false);
    const [editing, setEditing] = useState(() => pageState?.editing ?? false);
    const [searchQuery, setSearchQuery] = useState('');
    const [archivedNotesExpanded, setArchivedNotesExpanded] = useState(false);

    // Sync local state when project changes
    useEffect(() => {
        if (project) {
            setName(project.name);
            setDescription(project.description);
        }
    }, [project?.name, project?.description]);

    // Load shares for this project
    const loadShares = useCallback(async () => {
        if (!id || !isCreator) return;
        setSharesLoading(true);
        const shareRecords = await getSharesForProject(id);
        // Fetch names and emails for each shared user
        const sharesWithNames: (ProjectShared & { fullName?: string; email?: string })[] = [];
        for (const share of shareRecords) {
            const { data } = await supabase
                .from('users')
                .select('fullName, email')
                .eq('recordID', share.sharedToID)
                .single();
            sharesWithNames.push({ ...share, fullName: data?.fullName || share.sharedToID, email: data?.email || '' });
        }
        setShares(sharesWithNames);
        try {
            localStorage.setItem(`cachedProjectShares_${id}`, JSON.stringify(sharesWithNames));
        } catch { /* ignore */ }
        setSharesLoading(false);
    }, [id, isCreator, getSharesForProject]);

    useEffect(() => {
        loadShares();
    }, [loadShares]);

    // Load recently shared-with users when share dialog opens
    useEffect(() => {
        if (!shareDialogOpen || !currentUserID) return;
        getRecentlySharedWithUsers(currentUserID).then(setRecentUsers);
    }, [shareDialogOpen, currentUserID]);

    // Clear error when store error changes
    useEffect(() => {
        if (storeError) {
            setError(storeError);
        }
    }, [storeError]);

    // Filter notes and tasks belonging to this project, pinned notes first
    const projectNotes = useMemo(() => {
        const allNotes = [...notes, ...sharedNotes]
            .filter((n) => n.projectID === id)
            .sort((a, b) => (a.pinned === b.pinned ? 0 : a.pinned ? -1 : 1));
        if (!searchQuery.trim()) return allNotes;
        const q = searchQuery.toLowerCase();
        return allNotes.filter(
            (n) => n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q)
        );
    }, [notes, sharedNotes, id, searchQuery]);

    // Fetch archived notes for the project
    useEffect(() => {
        fetchArchivedNotes();
    }, [fetchArchivedNotes]);

    // Filter archived notes belonging to this project
    const archivedProjectNotes = useMemo(() => {
        const filtered = archivedNotes.filter((n) => n.projectID === id);
        if (!searchQuery.trim()) return filtered;
        const q = searchQuery.toLowerCase();
        return filtered.filter(
            (n) => n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q)
        );
    }, [archivedNotes, id, searchQuery]);

    // Fetch list items for checklist-type notes (for card previews)
    useEffect(() => {
        const listNotes = projectNotes.filter((n) => n.noteType === 'list');
        for (const note of listNotes) {
            if (!listItems[note.recordID]) {
                fetchListItems(note.recordID);
            }
        }
    }, [projectNotes]);

    // Fetch list items for archived checklist notes when expanded
    useEffect(() => {
        if (!archivedNotesExpanded) return;
        const listNotes = archivedProjectNotes.filter((n) => n.noteType === 'list');
        for (const note of listNotes) {
            if (!listItems[note.recordID]) {
                fetchListItems(note.recordID);
            }
        }
    }, [archivedNotesExpanded, archivedProjectNotes]);

    const projectTasks = useMemo(() => {
        const all = tasks.filter((t) => t.projectID === id);
        if (!searchQuery.trim()) return all;
        const q = searchQuery.toLowerCase();
        return all.filter(
            (t) => t.title.toLowerCase().includes(q) || t.body.toLowerCase().includes(q)
        );
    }, [tasks, id, searchQuery]);

    // Sort tasks: due date ascending (no due date at end), split open vs completed
    const sortByDueDate = (a: Task, b: Task): number => {
        if (a.dueDate != null && b.dueDate != null) return a.dueDate - b.dueDate;
        if (a.dueDate != null) return -1;
        if (b.dueDate != null) return 1;
        return b.createdAt - a.createdAt;
    };

    const openProjectTasks = useMemo(
        () => projectTasks.filter((t) => t.status === 'open').sort(sortByDueDate),
        [projectTasks]
    );
    const completedProjectTasks = useMemo(
        () => projectTasks.filter((t) => t.status === 'completed').sort(sortByDueDate),
        [projectTasks]
    );

    if (!project) {
        if (loading || !hasFetched) {
            return (
                <Box sx={{ p: 2, display: 'flex', justifyContent: 'center', mt: 4 }}>
                    <CircularProgress />
                </Box>
            );
        }
        return (
            <Box sx={{ p: 2 }}>
                <IconButton onClick={closeDetail} aria-label="Back to projects" sx={{ mb: 1 }}>
                    <ArrowBackIcon />
                </IconButton>
                <Typography variant="h6" color="error">
                    Project not found
                </Typography>
                <Button onClick={closeDetail} sx={{ mt: 2 }}>
                    Back to Projects
                </Button>
            </Box>
        );
    }

    const handleNameBlur = async () => {
        if (name === project.name) return;
        const validation = validateProjectName(name);
        if (!validation.valid) {
            setNameError(validation.error || 'Invalid project name');
            return;
        }
        setNameError('');
        setError('');
        const success = await updateProject(project.recordID, { name });
        if (!success) {
            setError('Failed to update project name');
        }
    };

    const handleBack = () => {
        // If project still has the default placeholder name and no description, delete it
        if (name.trim() === '' || name.trim() === 'Untitled project') {
            if (!description.trim() && projectNotes.length === 0 && projectTasks.length === 0) {
                deleteProject(project.recordID);
            }
        }
        closeDetail();
    };

    const handleDescriptionBlur = async () => {
        if (description === project.description) return;
        setError('');
        const success = await updateProject(project.recordID, { description });
        if (!success) {
            setError('Failed to update project description');
        }
    };

    const handleShare = async (userID?: string) => {
        const targetID = userID || shareEmail.trim();
        if (!targetID) return;
        setError('');
        const success = await shareProject(project.recordID, targetID);
        if (success) {
            setShareEmail('');
            setSearchResults([]);
            await loadShares();
        }
        // Error is set by the store if it fails
    };

    const handleSearchUsers = async (query: string) => {
        setShareEmail(query);
        if (query.trim().length < 2) {
            setSearchResults([]);
            return;
        }
        setSearchLoading(true);
        const results = await searchUsers(query, currentUserID);
        // Filter out already-shared users
        const sharedIDs = new Set(shares.map((s) => s.sharedToID));
        setSearchResults(results.filter((u) => !sharedIDs.has(u.recordID)));
        setSearchLoading(false);
    };

    const handleUnshare = async (sharedToID: string) => {
        setError('');
        const success = await unshareProject(project.recordID, sharedToID);
        if (success) {
            setShares((prev) => prev.filter((s) => s.sharedToID !== sharedToID));
        }
    };

    const handleDelete = async () => {
        setDeleteDialogOpen(false);
        const success = await deleteProject(project.recordID);
        if (success) {
            closeDetail();
        } else {
            setError('Failed to delete project');
        }
    };

    const handleAddNote = async () => {
        const newNote = await createNote(project.recordID);
        if (newNote) {
            openChildNote(newNote.recordID);
        }
    };

    const handleAddTask = async () => {
        const task = await createBlankTask(project.recordID);
        openChildTask(task.recordID);
    };

    const handleDeleteAllCompletedInProject = async () => {
        setDeleteCompletedDialogOpen(false);
        setDeletingCompleted(true);
        for (const task of completedProjectTasks) {
            await deleteTask(task.recordID);
        }
        setDeletingCompleted(false);
    };

    const formatDueDate = (dueDate: number): { label: string; color: 'default' | 'warning' | 'error' } => {
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const date = new Date(dueDate);
        const dateOnly = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        const diffDays = Math.round((dateOnly.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

        // Check if a specific time is set (not midnight)
        const hasTime = date.getHours() !== 0 || date.getMinutes() !== 0;
        const timeSuffix = hasTime
            ? ` ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
            : '';

        if (diffDays < 0) {
            const label = date.toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
                year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
            });
            return { label: `Overdue · ${label}${timeSuffix}`, color: 'error' };
        }
        if (diffDays === 0) return { label: `Today${timeSuffix}`, color: 'warning' };
        if (diffDays === 1) return { label: `Tomorrow${timeSuffix}`, color: 'default' };
        if (diffDays <= 7) {
            const dayName = date.toLocaleDateString(undefined, { weekday: 'short' });
            return { label: `${dayName}${timeSuffix}`, color: 'default' };
        }

        const label = date.toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
        });
        return { label: `${label}${timeSuffix}`, color: 'default' };
    };

    // Hosted details fill the available width.
    const embedded = idProp != null;

    const childDetail = openChild?.type === 'note' ? (
        <NoteDetailPage key={openChild.id} id={openChild.id} onBack={closeChild}
            backLabel={showChildInPage ? 'Back to project' : undefined} />
    ) : openChild?.type === 'task' ? (
        <TaskDetailPage key={openChild.id} id={openChild.id} onBack={closeChild}
            backLabel={showChildInPage ? 'Back to project' : undefined} />
    ) : null;

    const projectTotalTasks = desktop ? tasks.filter(task => task.projectID === id) : [];
    const completedTotal = projectTotalTasks.filter(task => task.status === 'completed').length;
    const showSharing = desktop && Boolean((currentUserID && !isCreator) || shares.length);
    const projectNoteSurfaceSx = desktop ? {
        bgcolor: theme.palette.mode === 'dark' ? '#2b2d31' : '#f0f2f5',
        '&:hover': { bgcolor: theme.palette.mode === 'dark' ? '#32353a' : '#e8ecf0' },
        '& .MuiTypography-caption, & .MuiTypography-body2': {
            color: theme.palette.mode === 'dark' ? 'text.secondary' : '#475569',
        },
    } : undefined;
    const searchField = (
        <TextField
            size="small"
            placeholder="Search notes & tasks..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            fullWidth
            sx={desktop ? { maxWidth: 420, bgcolor: "background.paper" } : { mb: 2 }}
            slotProps={{
                htmlInput: desktop ? { 'aria-label': 'Search project notes and tasks' } : undefined,
                input: {
                    startAdornment: (
                        <InputAdornment position="start">
                            <SearchIcon fontSize="small" color="action" />
                        </InputAdornment>
                    ),
                    endAdornment: searchQuery ? (
                        <InputAdornment position="end">
                            <IconButton size="small" onClick={() => setSearchQuery('')} aria-label="Clear search">
                                <ClearIcon fontSize="small" />
                            </IconButton>
                        </InputAdornment>
                    ) : null,
                },
            }}
        />
    );

    const projectContent = (
        <Box hidden={showChildInPage} sx={{ maxWidth: embedded ? '100%' : 600, mx: 'auto', width: '100%' }}>
            {/* Header with back button and menu */}
            <Box
                sx={{ display: "flex", alignItems: desktop ? "center" : "flex-start", justifyContent: "space-between", mb: desktop ? 2 : 1, gap: desktop ? 1 : 0, flexWrap: desktop ? "wrap" : undefined }}>
                <DetailBackButton desktop={desktop} label="Back to projects" onClick={handleBack} />
                {/* Shared indicator avatars */}
                {!desktop && !isCreator && (
                    <Avatar
                        src={`https://api.dicebear.com/9.x/shapes/svg?seed=${project.creatorID}`}
                        sx={{ width: 28, height: 28, mt: 0.75, mr: 0.75 }}
                    />
                )}
                {!desktop && isCreator && shares.length > 0 && (
                    <Box sx={{ display: 'flex', mt: 0.75, mr: 0.75 }}>
                        {shares.slice(0, 3).map((share) => (
                            <Avatar
                                key={share.sharedToID}
                                src={`https://api.dicebear.com/9.x/shapes/svg?seed=${share.sharedToID}`}
                                sx={{ width: 28, height: 28, ml: -0.5, '&:first-of-type': { ml: 0 } }}
                            />
                        ))}
                    </Box>
                )}
                {!desktop && searchField}
                {desktop && isCreator && (
                    <>
                        <Button variant="outlined" startIcon={editing ? <EditOffIcon /> : <EditIcon />}
                            onClick={() => setEditing(!editing)}>
                            {editing ? 'Done editing' : 'Edit details'}
                        </Button>
                        <Button variant="outlined" startIcon={<ShareIcon />} disabled={!hasPro}
                            onClick={() => setShareDialogOpen(true)}>
                            {hasPro ? 'Share' : 'Share (Pro)'}
                        </Button>
                    </>
                )}
                {isCreator && (
                    <>
                        <IconButton
                            onClick={(e) => setMenuAnchorEl(e.currentTarget)}
                            aria-label="More options"
                            aria-controls={menuOpen ? 'project-actions-menu' : undefined}
                            aria-haspopup="true"
                            aria-expanded={menuOpen ? 'true' : undefined}
                        >
                            <MoreVertIcon />
                        </IconButton>
                        <Menu
                            id="project-actions-menu"
                            anchorEl={menuAnchorEl}
                            open={menuOpen}
                            onClose={() => setMenuAnchorEl(null)}
                        >
                            {!desktop && (
                                <MenuItem onClick={() => { setMenuAnchorEl(null); setEditing(!editing); }}>
                                    <ListItemIcon>{editing ? <EditOffIcon fontSize="small" /> : <EditIcon fontSize="small" />}</ListItemIcon>
                                    <ListItemText>{editing ? 'Done editing' : 'Edit details'}</ListItemText>
                                </MenuItem>
                            )}
                            {!desktop && (
                                <MenuItem onClick={() => { setMenuAnchorEl(null); setShareDialogOpen(true); }} disabled={!hasPro}>
                                    <ListItemIcon><ShareIcon fontSize="small" /></ListItemIcon>
                                    <ListItemText>{hasPro ? 'Share' : 'Share (Pro)'}</ListItemText>
                                </MenuItem>
                            )}
                            <MenuItem onClick={() => { setMenuAnchorEl(null); setDeleteDialogOpen(true); }}>
                                <ListItemIcon><DeleteIcon fontSize="small" color="error" /></ListItemIcon>
                                <ListItemText sx={{ color: 'error.main' }}>Delete</ListItemText>
                            </MenuItem>
                        </Menu>
                    </>
                )}
            </Box>

            {/* Error display */}
            {error && (
                <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>
                    {error}
                </Alert>
            )}

            <Box sx={desktop ? {
                ...detailPanelSx, mb: 2.5, display: 'grid', alignItems: 'center', gap: 3,
                gridTemplateColumns: projectTotalTasks.length || showSharing ? 'minmax(0, 1fr) minmax(200px, 30%)' : 'minmax(0, 1fr)',
            } : { display: 'contents' }}>
                <Box sx={desktop ? { minWidth: 0 } : { display: 'contents' }}>
                    {/* Project Name & Description */}
                    {editing ? (
                        <>
                            <TextField
                                fullWidth
                                variant="standard"
                                label="Project Name"
                                autoFocus
                                value={name}
                                onFocus={(e) => (e.target as HTMLInputElement).select()}
                                onChange={(e) => {
                                    setName(e.target.value);
                                    if (nameError) {
                                        const validation = validateProjectName(e.target.value);
                                        if (validation.valid) setNameError('');
                                    }
                                }}
                                onBlur={handleNameBlur}
                                error={!!nameError}
                                helperText={nameError}
                                slotProps={{ htmlInput: { maxLength: 100 } }}
                                sx={{ mb: 2 }}
                            />
                            <TextField
                                fullWidth
                                label="Description"
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                onBlur={handleDescriptionBlur}
                                multiline
                                minRows={2}
                                maxRows={6}
                                sx={{ mb: 2 }}
                            />
                        </>
                    ) : (
                        <Box sx={{ mb: desktop ? 0 : 2 }}>
                            <Typography variant="h4" component={desktop ? "h1" : "h4"} sx={{
                                fontWeight: 600, fontStyle: project.name ? 'normal' : 'italic',
                                color: project.name ? 'text.primary' : 'text.secondary',
                                '@container (min-width: 0px)': { overflowWrap: 'anywhere', fontSize: desktop ? 'clamp(1.9rem, 3.4vw, 2.65rem)' : '1.75rem', letterSpacing: '-0.035em' },
                            }}>
                                {project.name || 'Untitled'}
                            </Typography>
                            {project.description && (
                                <Typography variant="body2" color="text.secondary" sx={{
                                    mt: 0.5, whiteSpace: 'pre-wrap', '@container (min-width: 0px)': { overflowWrap: 'anywhere' },
                                }}>
                                    {project.description}
                                </Typography>
                            )}
                        </Box>
                    )}
                </Box>
                {(projectTotalTasks.length > 0 || showSharing) && (
                    <Box sx={{ minWidth: 0, pl: 2.5, borderLeft: 1, borderColor: 'divider' }}>
                        {projectTotalTasks.length > 0 && (<>
                            <Typography variant="subtitle2" color="text.secondary">Task progress</Typography>
                            <Typography sx={{ fontSize: 26, letterSpacing: "-0.035em", fontWeight: 700, my: 0.5, fontVariantNumeric: 'tabular-nums' }}>
                                {completedTotal} of {projectTotalTasks.length}
                            </Typography>
                            <LinearProgress variant="determinate" value={completedTotal / projectTotalTasks.length * 100}
                                aria-label="Project task completion"
                                color={completedTotal === projectTotalTasks.length ? 'success' : 'primary'}
                                sx={{ borderRadius: 1, height: 5 }} />
                        </>)}
                        {showSharing && <SharingDetails creatorID={project.creatorID} creatorLabel="Project owner" recipients={isCreator ? shares : undefined} />}
                    </Box>
                )}
            </Box>
            {desktop && <Box sx={{ mb: 2 }}>{searchField}</Box>}

            <Box sx={desktop ? {
                display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.12fr)', gap: 2.5, alignItems: 'start',
            } : { display: 'contents' }}>
                <Box component={desktop ? 'section' : 'div'} aria-label={desktop ? 'Project notes' : undefined}
                    sx={desktop ? { ...detailPanelSx, containerType: 'inline-size' } : { display: 'contents' }}>
                    {/* Notes in this project */}
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <Typography component={desktop ? "h2" : "h6"} variant="h6" gutterBottom>
                            Notes
                        </Typography>
                        <Button
                            size="small"
                            startIcon={<AddIcon />}
                            onClick={handleAddNote}
                        >
                            Add Note
                        </Button>
                    </Box>
                    {projectNotes.length === 0 ? (
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                            No notes in this project.
                        </Typography>
                    ) : (
                        <Grid container spacing={1.5} sx={{ mb: 2 }}>
                            {projectNotes.map((note) => (
                                <Grid size={desktop ? 12 : 6} key={note.recordID}
                                    sx={desktop ? { '@container (min-width: 440px)': { width: 'calc((100% - 12px) / 2)' } } : undefined}>
                                    <Paper
                                        elevation={4}
                                        sx={{
                                            ...projectNoteSurfaceSx,
                                            borderColor: note.pinned ? 'primary.main' : 'divider',
                                            borderRadius: "12px",
                                            cursor: 'pointer',
                                            height: '100%',
                                        }}
                                        onClick={() => openChildNote(note.recordID)}
                                    >
                                        <Box sx={{ p: 1, py: 1.5, display: 'flex', flexDirection: 'column', height: '100%' }}>
                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
                                                {note.pinned && <PushPinIcon color="primary" sx={{ fontSize: 14 }} />}
                                                {note.noteType === 'list'
                                                    ? <ChecklistIcon color="action" sx={{ fontSize: 14 }} />
                                                    : <NotesIcon color="action" sx={{ fontSize: 14 }} />
                                                }
                                                <Typography
                                                    variant="subtitle2"
                                                    noWrap
                                                    sx={{
                                                        flex: 1,
                                                        fontStyle: note.title ? 'normal' : 'italic',
                                                        color: note.title ? 'text.primary' : 'text.secondary',
                                                    }}
                                                >
                                                    {note.title || 'Untitled'}
                                                </Typography>
                                            </Box>
                                            {note.noteType !== 'list' && note.body && (
                                                <Typography
                                                    variant="body2"
                                                    color="text.secondary"
                                                    sx={{
                                                        display: '-webkit-box',
                                                        WebkitLineClamp: 2,
                                                        WebkitBoxOrient: 'vertical',
                                                        overflow: 'hidden',
                                                        fontSize: '0.75rem',
                                                        mb: 0.5,
                                                    }}
                                                >
                                                    {note.body}
                                                </Typography>
                                            )}
                                            {note.noteType === 'list' && listItems[note.recordID] && listItems[note.recordID].length > 0 && (
                                                <Box sx={{ mb: 0.5 }}>
                                                    {listItems[note.recordID].slice(0, 2).map((item) => (
                                                        <Typography
                                                            key={item.recordID}
                                                            variant="body2"
                                                            color="text.secondary"
                                                            noWrap
                                                            sx={{
                                                                fontSize: '0.75rem',
                                                                textDecoration: item.isCompleted ? 'line-through' : 'none',
                                                                opacity: item.isCompleted ? 0.6 : 1,
                                                            }}
                                                        >
                                                            {item.isCompleted ? '☑' : '☐'} {item.title || 'Untitled'}
                                                        </Typography>
                                                    ))}
                                                </Box>
                                            )}
                                            <Typography variant="caption" color="text.secondary" sx={{ mt: 'auto' }}>
                                                {new Date(note.updatedAt).toLocaleDateString()}
                                            </Typography>
                                        </Box>
                                    </Paper>
                                </Grid>
                            ))}
                        </Grid>
                    )}

                    {/* Archived notes in this project (collapsed) */}
                    {archivedProjectNotes.length > 0 && (
                        <>
                            <Box
                                onClick={() => setArchivedNotesExpanded(!archivedNotesExpanded)}
                                sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    cursor: 'pointer',
                                    mt: projectNotes.length > 0 ? 1 : 0,
                                    mb: 1,
                                    px: 1,
                                    py: 0.5,
                                    borderRadius: 1,
                                    '&:hover': { bgcolor: 'action.hover' },
                                }}
                            >
                                {archivedNotesExpanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
                                <Typography variant="body2" color="text.secondary" sx={{ ml: 0.5 }}>
                                    Archived ({archivedProjectNotes.length})
                                </Typography>
                            </Box>
                            <Collapse in={archivedNotesExpanded}>
                                <Grid container spacing={1.5} sx={{ mb: 2 }}>
                                    {archivedProjectNotes.map((note) => (
                                        <Grid size={desktop ? 12 : 6} key={note.recordID}
                                            sx={desktop ? { '@container (min-width: 440px)': { width: 'calc((100% - 12px) / 2)' } } : undefined}>
                                            <Paper
                                                elevation={4}
                                                sx={{
                                                    ...projectNoteSurfaceSx,
                                                    borderRadius: "12px",
                                                    cursor: 'pointer',
                                                    height: '100%',
                                                    opacity: desktop ? 1 : 0.7,
                                                }}
                                                onClick={() => openChildNote(note.recordID)}
                                            >
                                                <Box sx={{ p: 1, py: 1.5, display: 'flex', flexDirection: 'column', height: '100%' }}>
                                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
                                                        {note.noteType === 'list'
                                                            ? <ChecklistIcon color="action" sx={{ fontSize: 14 }} />
                                                            : <NotesIcon color="action" sx={{ fontSize: 14 }} />
                                                        }
                                                        <Typography
                                                            variant="subtitle2"
                                                            noWrap
                                                            sx={{
                                                                flex: 1,
                                                                fontStyle: note.title ? 'normal' : 'italic',
                                                                color: note.title ? 'text.primary' : 'text.secondary',
                                                            }}
                                                        >
                                                            {note.title || 'Untitled'}
                                                        </Typography>
                                                    </Box>
                                                    {note.noteType !== 'list' && note.body && (
                                                        <Typography
                                                            variant="body2"
                                                            color="text.secondary"
                                                            sx={{
                                                                display: '-webkit-box',
                                                                WebkitLineClamp: 2,
                                                                WebkitBoxOrient: 'vertical',
                                                                overflow: 'hidden',
                                                                fontSize: '0.75rem',
                                                                mb: 0.5,
                                                            }}
                                                        >
                                                            {note.body}
                                                        </Typography>
                                                    )}
                                                    {note.noteType === 'list' && listItems[note.recordID] && listItems[note.recordID].length > 0 && (
                                                        <Box sx={{ mb: 0.5 }}>
                                                            {listItems[note.recordID].slice(0, 2).map((item) => (
                                                                <Typography
                                                                    key={item.recordID}
                                                                    variant="body2"
                                                                    color="text.secondary"
                                                                    noWrap
                                                                    sx={{
                                                                        fontSize: '0.75rem',
                                                                        textDecoration: item.isCompleted ? 'line-through' : 'none',
                                                                        opacity: item.isCompleted ? 0.6 : 1,
                                                                    }}
                                                                >
                                                                    {item.isCompleted ? '☑' : '☐'} {item.title || 'Untitled'}
                                                                </Typography>
                                                            ))}
                                                        </Box>
                                                    )}
                                                    <Typography variant="caption" color="text.secondary" sx={{ mt: 'auto' }}>
                                                        {new Date(note.updatedAt).toLocaleDateString()}
                                                    </Typography>
                                                </Box>
                                            </Paper>
                                        </Grid>
                                    ))}
                                </Grid>
                            </Collapse>
                        </>
                    )}
                </Box>
                <Box component={desktop ? 'section' : 'div'} aria-label={desktop ? 'Project tasks' : undefined}
                    sx={desktop ? detailPanelSx : { display: 'contents' }}>
                    {/* Tasks in this project */}
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <Typography component={desktop ? "h2" : "h6"} variant="h6" gutterBottom>
                            Tasks
                        </Typography>
                        <Button
                            size="small"
                            startIcon={<AddIcon />}
                            onClick={handleAddTask}
                        >
                            Add Task
                        </Button>
                    </Box>
                    {projectTasks.length === 0 ? (
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                            No tasks in this project.
                        </Typography>
                    ) : (
                        <>
                            {openProjectTasks.length > 0 && (
                                <List disablePadding sx={{ mb: 1 }}>
                                    {openProjectTasks.map((task) => (
                                        <ListItem key={task.recordID} disablePadding divider>
                                            <ListItemIcon sx={{ minWidth: 36, ml: 1 }}>
                                                <IconButton
                                                    edge="start"
                                                    size="small"
                                                    onClick={() => handleCompleteTask(task.recordID)}
                                                    aria-label="Complete task"
                                                >
                                                    <RadioButtonUncheckedIcon color="action" />
                                                </IconButton>
                                            </ListItemIcon>
                                            <ListItemButton onClick={() => openChildTask(task.recordID)}>
                                                <ListItemText
                                                    primary={task.title}
                                                    secondary={
                                                        (task.dueDate || task.isRecurring)
                                                            ? (
                                                                <Box component="span" sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 0.5 }}>
                                                                    {task.dueDate && (() => {
                                                                        const { label, color } = formatDueDate(task.dueDate);
                                                                        return (
                                                                            <Chip
                                                                                label={label}
                                                                                size="small"
                                                                                variant="outlined"
                                                                                color={color}
                                                                                sx={{ height: 20, fontSize: '0.75rem' }}
                                                                            />
                                                                        );
                                                                    })()}
                                                                    {task.isRecurring && (
                                                                        <Chip
                                                                            icon={<RepeatIcon sx={{ fontSize: '0.85rem' }} />}
                                                                            label="Recurring"
                                                                            size="small"
                                                                            variant="outlined"
                                                                            color="secondary"
                                                                            sx={{ height: 20, fontSize: '0.75rem' }}
                                                                        />
                                                                    )}
                                                                </Box>
                                                            )
                                                            : undefined
                                                    }
                                                    slotProps={{ secondary: { component: 'div' } }}
                                                />
                                            </ListItemButton>
                                        </ListItem>
                                    ))}
                                </List>
                            )}

                            {completedProjectTasks.length > 0 && (
                                <>
                                    <Box
                                        sx={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            mt: openProjectTasks.length > 0 ? 1 : 0,
                                            mb: 1,
                                            px: 1,
                                            py: 0.5,
                                            borderRadius: 1,
                                        }}
                                    >
                                        <Box
                                            onClick={() => setCompletedExpanded(!completedExpanded)}
                                            sx={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                cursor: 'pointer',
                                                flex: 1,
                                                '&:hover': { opacity: 0.7 },
                                            }}
                                        >
                                            {completedExpanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
                                            <Typography variant="body2" color="text.secondary" sx={{ ml: 0.5 }}>
                                                Completed ({completedProjectTasks.length})
                                            </Typography>
                                        </Box>
                                        <IconButton
                                            size="small"
                                            onClick={(e) => setCompletedMenuAnchor(e.currentTarget)}
                                            aria-label="Completed tasks options"
                                        >
                                            <MoreVertIcon fontSize="small" />
                                        </IconButton>
                                        <Menu
                                            anchorEl={completedMenuAnchor}
                                            open={Boolean(completedMenuAnchor)}
                                            onClose={() => setCompletedMenuAnchor(null)}
                                        >
                                            <MenuItem
                                                onClick={() => {
                                                    setCompletedMenuAnchor(null);
                                                    setDeleteCompletedDialogOpen(true);
                                                }}
                                            >
                                                <ListItemIcon><DeleteSweepIcon fontSize="small" color="error" /></ListItemIcon>
                                                <ListItemText sx={{ color: 'error.main' }}>Delete all completed</ListItemText>
                                            </MenuItem>
                                        </Menu>
                                    </Box>
                                    <Collapse in={completedExpanded}>
                                        <List disablePadding sx={{ mb: 2 }}>
                                            {completedProjectTasks.map((task) => (
                                                <ListItem key={task.recordID} disablePadding divider>
                                                    <ListItemIcon sx={{ minWidth: 36, ml: 1 }}>
                                                        <IconButton
                                                            edge="start"
                                                            size="small"
                                                            onClick={() => reopenTask(task.recordID)}
                                                            aria-label="Reopen task"
                                                        >
                                                            <CheckCircleIcon color="success" />
                                                        </IconButton>
                                                    </ListItemIcon>
                                                    <ListItemButton onClick={() => openChildTask(task.recordID)}>
                                                        <ListItemText
                                                            primary={task.title}
                                                            secondary={
                                                                (task.dueDate || task.isRecurring)
                                                                    ? (
                                                                        <Box component="span" sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 0.5 }}>
                                                                            {task.dueDate && (() => {
                                                                                const { label, color } = formatDueDate(task.dueDate);
                                                                                return (
                                                                                    <Chip
                                                                                        label={label}
                                                                                        size="small"
                                                                                        variant="outlined"
                                                                                        color={color}
                                                                                        sx={{ height: 20, fontSize: '0.75rem' }}
                                                                                    />
                                                                                );
                                                                            })()}
                                                                            {task.isRecurring && (
                                                                                <Chip
                                                                                    icon={<RepeatIcon sx={{ fontSize: '0.85rem' }} />}
                                                                                    label="Recurring"
                                                                                    size="small"
                                                                                    variant="outlined"
                                                                                    color="secondary"
                                                                                    sx={{ height: 20, fontSize: '0.75rem' }}
                                                                                />
                                                                            )}
                                                                        </Box>
                                                                    )
                                                                    : undefined
                                                            }
                                                            slotProps={{
                                                                secondary: { component: 'div' },
                                                                primary: {
                                                                    sx: {
                                                                        textDecoration: 'line-through',
                                                                        color: 'text.secondary',
                                                                    },
                                                                },
                                                            }}
                                                        />
                                                    </ListItemButton>
                                                </ListItem>
                                            ))}
                                        </List>
                                    </Collapse>
                                </>
                            )}
                        </>
                    )}
                </Box>
            </Box>

            {/* Share dialog (creator only) */}
            {isCreator && (
                <Dialog open={shareDialogOpen} onClose={() => setShareDialogOpen(false)} fullWidth maxWidth="sm" slotProps={{ paper: dialogPaperStyles }}>
                    <Box sx={{ bgcolor: 'background.paper', height: '100%' }}>
                        <DialogTitle>Share Project</DialogTitle>
                        <DialogContent>
                            <TextField
                                size="small"
                                placeholder="Search by name or email"
                                value={shareEmail}
                                onChange={(e) => handleSearchUsers(e.target.value)}
                                fullWidth
                                sx={{ mt: 1, mb: 1 }}
                                slotProps={{
                                    input: {
                                        startAdornment: (
                                            <InputAdornment position="start">
                                                <SearchIcon fontSize="small" />
                                            </InputAdornment>
                                        ),
                                    },
                                }}
                            />

                            {/* Recent users (shown when not searching) */}
                            {!shareEmail.trim() && !pendingShareUser && (() => {
                                const sharedIDs = new Set(shares.map((s) => s.sharedToID));
                                const filtered = recentUsers.filter((u) => !sharedIDs.has(u.recordID));
                                if (filtered.length === 0) return null;
                                return (
                                    <>
                                        <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>
                                            Recently shared with
                                        </Typography>
                                        <List dense sx={{ mb: 2, maxHeight: 200, overflow: 'auto' }}>
                                            {filtered.map((user) => (
                                                <ListItemButton
                                                    key={user.recordID}
                                                    onClick={() => setPendingShareUser(user)}
                                                >
                                                    <ListItemAvatar>
                                                        <Avatar
                                                            src={`https://api.dicebear.com/9.x/shapes/svg?seed=${user.recordID}`}
                                                            sx={{ width: 32, height: 32 }}
                                                        />
                                                    </ListItemAvatar>
                                                    <ListItemText
                                                        primary={user.fullName || 'Unnamed'}
                                                        secondary={user.email}
                                                    />
                                                </ListItemButton>
                                            ))}
                                        </List>
                                    </>
                                );
                            })()}

                            {/* Search results */}
                            {searchResults.length > 0 && !pendingShareUser && (
                                <List dense sx={{ mb: 2, maxHeight: 200, overflow: 'auto' }}>
                                    {searchResults.map((user) => (
                                        <ListItemButton
                                            key={user.recordID}
                                            onClick={() => setPendingShareUser(user)}
                                        >
                                            <ListItemAvatar>
                                                <Avatar
                                                    src={`https://api.dicebear.com/9.x/shapes/svg?seed=${user.recordID}`}
                                                    sx={{ width: 32, height: 32 }}
                                                />
                                            </ListItemAvatar>
                                            <ListItemText
                                                primary={user.fullName || 'Unnamed'}
                                                secondary={user.email}
                                            />
                                        </ListItemButton>
                                    ))}
                                </List>
                            )}
                            {searchLoading && <CircularProgress size={20} sx={{ display: 'block', mx: 'auto', mb: 2 }} />}

                            {/* Confirm share prompt */}
                            {pendingShareUser && (
                                <Box sx={{ mb: 2, p: 2, borderRadius: 2, bgcolor: 'action.hover' }}>
                                    <Typography variant="body2" sx={{ mb: 1.5 }}>
                                        Share this project with <strong>{pendingShareUser.fullName || pendingShareUser.email}</strong>?
                                    </Typography>
                                    <Box sx={{ display: 'flex', gap: 1 }}>
                                        <Button
                                            variant="contained"
                                            size="small"
                                            onClick={() => {
                                                handleShare(pendingShareUser.recordID);
                                                setPendingShareUser(null);
                                            }}
                                        >
                                            Confirm
                                        </Button>
                                        <Button
                                            size="small"
                                            onClick={() => setPendingShareUser(null)}
                                        >
                                            Cancel
                                        </Button>
                                    </Box>
                                </Box>
                            )}

                            {sharesLoading ? (
                                <CircularProgress size={20} sx={{ mb: 2 }} />
                            ) : shares.length > 0 ? (
                                <>
                                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                                        Shared with:
                                    </Typography>
                                    <List dense sx={{ mb: 1 }}>
                                        {shares.map((share) => (
                                            <ListItem
                                                key={share.recordID}
                                                secondaryAction={
                                                    <IconButton
                                                        edge="end"
                                                        aria-label="remove share"
                                                        onClick={() => handleUnshare(share.sharedToID)}
                                                        size="small"
                                                    >
                                                        <PersonRemoveIcon fontSize="small" />
                                                    </IconButton>
                                                }
                                            >
                                                <ListItemAvatar>
                                                    <Avatar
                                                        src={`https://api.dicebear.com/9.x/shapes/svg?seed=${share.sharedToID}`}
                                                        sx={{ width: 32, height: 32 }}
                                                    />
                                                </ListItemAvatar>
                                                <ListItemText
                                                    primary={share.fullName || share.sharedToID}
                                                    secondary={share.email}
                                                />
                                            </ListItem>
                                        ))}
                                    </List>
                                </>
                            ) : (
                                <Typography variant="body2" color="text.secondary">
                                    Not shared with anyone.
                                </Typography>
                            )}
                        </DialogContent>
                        <DialogActions>
                            <Button onClick={() => setShareDialogOpen(false)}>Done</Button>
                        </DialogActions>
                    </Box>
                </Dialog>
            )}

            {/* Delete confirmation dialog */}
            <Dialog open={deleteDialogOpen} onClose={() => setDeleteDialogOpen(false)} slotProps={{ paper: dialogPaperStyles }}>
                <Box sx={{ bgcolor: 'background.paper', height: '100%' }}>
                    <DialogTitle>Delete Project</DialogTitle>
                    <DialogContent>
                        <DialogContentText>
                            Are you sure you want to delete "{project.name}"? This will remove the project and unlink all associated notes and tasks (they will not be deleted, but will no longer belong to any project).
                        </DialogContentText>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setDeleteDialogOpen(false)}>Cancel</Button>
                        <Button onClick={handleDelete} color="error" variant="contained">
                            Delete
                        </Button>
                    </DialogActions>
                </Box>
            </Dialog>

            {/* Delete all completed tasks in project dialog */}
            <Dialog open={deleteCompletedDialogOpen} onClose={() => setDeleteCompletedDialogOpen(false)}>
                <DialogTitle>Delete Completed Tasks</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        Are you sure you want to delete {completedProjectTasks.length} completed task{completedProjectTasks.length !== 1 ? 's' : ''} in this project? This cannot be undone.
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setDeleteCompletedDialogOpen(false)}>Cancel</Button>
                    <Button onClick={handleDeleteAllCompletedInProject} color="error" variant="contained" disabled={deletingCompleted}>
                        {deletingCompleted ? 'Deleting…' : 'Delete All'}
                    </Button>
                </DialogActions>
            </Dialog>

            {/* The mobile child viewer keeps the project in place behind its full-screen dialog. */}
            <Dialog
                open={openChild != null && !showChildInPage}
                onClose={closeChild}
                fullScreen
                slotProps={{
                    paper: {
                        sx: {
                            backgroundImage: theme.palette.mode === 'dark'
                                ? 'linear-gradient(to bottom right, #161616, #252525)'
                                : 'linear-gradient(to bottom right, #eee, #fff)',
                            bgcolor: theme.palette.mode === 'dark' ? '#171717' : 'grey.100',
                        },
                    },
                }}
            >
                <Box sx={{ p: 2 }}>{!showChildInPage && childDetail}</Box>
            </Dialog>

        </Box>
    );

    return (
        <>
            {projectContent}
            {showChildInPage && (
                <Box component="section" aria-label={openChild?.type === 'note' ? 'Note details' : 'Task details'}>
                    {childDetail}
                </Box>
            )}
        </>
    );
}
