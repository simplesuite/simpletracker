import ListItemButton from '@mui/material/ListItemButton';
import FilterListIcon from '@mui/icons-material/FilterList';
import { cardGridSx, collectionSx, CreateButton, desktopCardSx, DesktopEmptyState, DesktopCollectionBar, desktopSearchSx } from './desktop/CollectionControls';
import { desktopPaneInset, desktopQuery, useDesktopLayout } from '../lib/useDesktopLayout';
import React from "react";
import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Fab from "@mui/material/Fab";
import AddIcon from "@mui/icons-material/Add";
import Chip from "@mui/material/Chip";
import FolderIcon from "@mui/icons-material/Folder";
import SearchIcon from "@mui/icons-material/Search";
import ClearIcon from "@mui/icons-material/Clear";
import PushPinIcon from "@mui/icons-material/PushPin";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ChecklistIcon from "@mui/icons-material/Checklist";
import CircularProgress from "@mui/material/CircularProgress";
import Collapse from "@mui/material/Collapse";
import Fade from "@mui/material/Fade";
import TextField from "@mui/material/TextField";
import InputAdornment from "@mui/material/InputAdornment";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import NoteOutlinedIcon from "@mui/icons-material/NoteOutlined";
import { Link as RouterLink, useNavigate, useParams } from "react-router-dom";
import { useNoteStore } from '@simpletracker/core';
import { useProjectStore } from '@simpletracker/core';
import { useGlobalStore } from "../store/globalStore";
import { supabase } from "../lib/supabase";
import type { Note } from '@simpletracker/core';
import Avatar from "@mui/material/Avatar";

function formatTimestamp(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (isToday) {
    return date.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
  }

  const isThisYear = date.getFullYear() === now.getFullYear();
  if (isThisYear) {
    return date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  }

  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function NotesPage() {
  const desktop = useDesktopLayout();
  const navigate = useNavigate();
  const { id: selectedNoteID } = useParams<{ id: string }>();
  const notes = useNoteStore((s) => s.notes);
  const archivedNotes = useNoteStore((s) => s.archivedNotes);
  const sharedNotes = useNoteStore((s) => s.sharedNotes);
  const loading = useNoteStore((s) => s.loading);
  const fetchNotes = useNoteStore((s) => s.fetchNotes);
  const fetchArchivedNotes = useNoteStore((s) => s.fetchArchivedNotes);
  const createNote = useNoteStore((s) => s.createNote);
  const listItems = useNoteStore((s) => s.listItems);
  const fetchListItems = useNoteStore((s) => s.fetchListItems);
  const currentUserID = useGlobalStore((s) => s.currentUser.recordID);
  const projects = useProjectStore((s) => s.projects);
  const sharedProjectIDs = useProjectStore((s) => s.sharedProjectIDs);

  // Map projectID -> sharedToID for showing shared-via-project avatar
  const sharedByMeProjectUserMap = React.useMemo<Map<string, string>>(() => {
    try {
      const raw = localStorage.getItem('cachedSharedByMeProjectUserMap');
      if (raw) return new Map(JSON.parse(raw) as [string, string][]);
    } catch { /* ignore */ }
    return new Map();
  }, []);

  const [searchQuery, setSearchQuery] = React.useState("");
  const [selectedProjectIDs, setSelectedProjectIDs] = React.useState<Set<string>>(new Set());
  const [archivedExpanded, setArchivedExpanded] = React.useState(false);
  const [sharedByMeNoteIDs, setSharedByMeNoteIDs] = React.useState<Set<string>>(
    () => {
      try {
        const cached = localStorage.getItem("sharedByMeNoteIDs");
        if (cached) return new Set(JSON.parse(cached) as string[]);
      } catch { }
      return new Set();
    },
  );
  // Map noteID -> first sharedToID for showing the avatar
  const [sharedByMeNoteUserMap, setSharedByMeNoteUserMap] = React.useState<Map<string, string>>(
    () => {
      try {
        const cached = localStorage.getItem("sharedByMeNoteUserMap");
        if (cached) return new Map(JSON.parse(cached) as [string, string][]);
      } catch { }
      return new Map();
    },
  );

  // Fetch which of my notes are shared with others
  React.useEffect(() => {
    const fetchSharedByMe = async () => {
      const ownedNoteIDs = notes
        .filter((n) => n.creatorID === currentUserID)
        .map((n) => n.recordID);
      if (ownedNoteIDs.length === 0) {
        setSharedByMeNoteIDs(new Set());
        setSharedByMeNoteUserMap(new Map());
        localStorage.setItem("sharedByMeNoteIDs", "[]");
        return;
      }
      const { data } = await supabase
        .from("notes_shared")
        .select("noteID, sharedToID")
        .in("noteID", ownedNoteIDs);
      if (data) {
        const ids = data.map((r) => r.noteID);
        setSharedByMeNoteIDs(new Set(ids));
        localStorage.setItem("sharedByMeNoteIDs", JSON.stringify(ids));
        // Build map of noteID -> first sharedToID
        const userMap = new Map<string, string>();
        for (const r of data) {
          if (!userMap.has(r.noteID)) {
            userMap.set(r.noteID, r.sharedToID);
          }
        }
        setSharedByMeNoteUserMap(userMap);
        try {
          localStorage.setItem("sharedByMeNoteUserMap", JSON.stringify([...userMap.entries()]));
        } catch { /* ignore */ }
      }
    };
    fetchSharedByMe();
  }, [notes, currentUserID]);

  // Build a map of projectID -> project name for quick lookup
  const projectNameMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) {
      map.set(p.recordID, p.name);
    }
    return map;
  }, [projects]);

  // Sort projects by most notes descending
  const sortedProjects = React.useMemo(() => {
    const allNotes = [...notes, ...sharedNotes];
    return [...projects].sort((a, b) => {
      const aCount = allNotes.filter((n) => n.projectID === a.recordID).length;
      const bCount = allNotes.filter((n) => n.projectID === b.recordID).length;
      return bCount - aCount;
    });
  }, [projects, notes, sharedNotes]);

  React.useEffect(() => {
    fetchNotes();
    fetchArchivedNotes();
  }, [fetchNotes, fetchArchivedNotes]);

  // Fetch list items for checklist-type notes (for card previews)
  React.useEffect(() => {
    const listNotes = [...notes, ...sharedNotes].filter((n) => n.noteType === "list");
    for (const note of listNotes) {
      if (!listItems[note.recordID]) {
        fetchListItems(note.recordID);
      }
    }
  }, [notes, sharedNotes]);

  const handleCreateNote = async () => {
    const newNote = await createNote();
    if (newNote) {
      navigate(`/notes/${newNote.recordID}`);
    }
  };

  // Combine own notes and shared notes for the active view, sorted by pinned first then updatedAt desc
  const activeNotes: Note[] = React.useMemo(() => {
    const combined = [...notes, ...sharedNotes];
    // Deduplicate by recordID (in case of overlap)
    const map = new Map<string, Note>();
    for (const note of combined) {
      map.set(note.recordID, note);
    }
    return Array.from(map.values()).sort((a, b) => {
      // Pinned notes come first
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      // Then sort by updatedAt desc
      return b.updatedAt - a.updatedAt;
    });
  }, [notes, sharedNotes]);

  // Filter active notes by search query and selected projects
  const filteredActiveNotes = React.useMemo(() => {
    let filtered = activeNotes;
    if (selectedProjectIDs.size > 0) {
      filtered = filtered.filter((n) => n.projectID && selectedProjectIDs.has(n.projectID));
    }
    if (!searchQuery.trim()) return filtered;
    const q = searchQuery.toLowerCase();
    return filtered.filter(
      (n) =>
        n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q),
    );
  }, [activeNotes, searchQuery, selectedProjectIDs]);

  // Filter archived notes by search query and selected projects
  const filteredArchivedNotes = React.useMemo(() => {
    let filtered = archivedNotes;
    if (selectedProjectIDs.size > 0) {
      filtered = filtered.filter((n) => n.projectID && selectedProjectIDs.has(n.projectID));
    }
    if (!searchQuery.trim()) return filtered;
    const q = searchQuery.toLowerCase();
    return filtered.filter(
      (n) =>
        n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q),
    );
  }, [archivedNotes, searchQuery, selectedProjectIDs]);

  const isSharedNote = (note: Note): boolean => {
    if (!currentUserID) return false;
    return note.creatorID !== currentUserID;
  };

  const renderNoteGrid = (noteList: Note[]) => (
    <Stack spacing={desktop ? 0 : 1.25} sx={desktop ? {
      ...cardGridSx, gridTemplateColumns: selectedNoteID ? 'minmax(0, 1fr)' : cardGridSx.gridTemplateColumns,
    } : undefined}>
      {noteList.map((note) => {
        const listPreview =
          note.noteType === "list" ? listItems[note.recordID] : undefined;
        const selected = note.recordID === selectedNoteID;
        return (
          <Paper
            key={note.recordID}
            component={desktop ? RouterLink : 'div'}
            {...(desktop ? { to: `/notes/${note.recordID}` } : {})}
            aria-current={selected ? "true" : undefined}
            sx={{
              ...desktopCardSx,
              position: "relative",
              borderRadius: "20px",
              border: "1px solid",
              borderColor: selected
                ? "primary.main"
                : note.pinned
                  ? "primary.main"
                  : "divider",
              boxShadow: selected
                ? (theme) => `0 0 0 1px ${theme.palette.primary.main}`
                : "none",
              cursor: "pointer",
              overflow: "hidden",
              transition: "background-color 0.15s ease, box-shadow 0.15s ease",
              bgcolor: selected ? "action.selected" : undefined,
              "&:hover": { bgcolor: selected ? "action.selected" : "action.hover" },
              // Sliding accent bar on the left edge of the selected item.
              "&::before": {
                content: '""',
                position: "absolute",
                left: 0,
                top: 0,
                bottom: 0,
                width: 4,
                bgcolor: "primary.main",
                borderTopLeftRadius: desktop ? "12px" : "20px",
                borderBottomLeftRadius: desktop ? "12px" : "20px",
                transform: selected ? "scaleX(1)" : "scaleX(0)",
                transformOrigin: "left center",
                opacity: selected ? 1 : 0,
                transition: "transform 0.2s ease, opacity 0.2s ease",
              },
            }}
            onClick={desktop ? undefined : () => navigate(`/notes/${note.recordID}`)}
          >
            <Box sx={{
              display: "flex", alignItems: desktop ? "flex-start" : "center", px: 2,
              py: desktop ? 2 : 1.5, gap: 1.5,
            }}>
              <Box
                sx={{
                  flexShrink: 0,
                  width: desktop ? 36 : 44,
                  height: desktop ? 36 : 44,
                  borderRadius: desktop ? "10px" : "15px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  bgcolor: "action.selected",
                  color: "primary.main",
                }}
              >
                {note.noteType === "list" ? (
                  <ChecklistIcon fontSize="small" />
                ) : (
                  <NoteOutlinedIcon fontSize="small" />
                )}
              </Box>

              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minWidth: 0 }}>
                  {note.pinned && (
                    <PushPinIcon color="primary" sx={{ fontSize: 15 }} />
                  )}
                  <Typography
                    variant="subtitle2"
                    noWrap
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      fontWeight: 600,
                      fontStyle: note.title ? "normal" : "italic",
                      color: note.title ? "text.primary" : "text.secondary",
                    }}
                  >
                    {note.title || "Untitled"}
                  </Typography>
                </Box>

                {note.noteType !== "list" && note.body && (
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{
                      display: "-webkit-box",
                      WebkitLineClamp: desktop && !selectedNoteID ? 4 : 2,
                      [desktopQuery]: { overflowWrap: "anywhere" },
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    }}
                  >
                    {note.body}
                  </Typography>
                )}

                {note.noteType === "list" && listPreview && listPreview.length > 0 && (
                  <Box>
                    {listPreview.slice(0, 2).map((item) => (
                      <Typography
                        key={item.recordID}
                        variant="body2"
                        color="text.secondary"
                        noWrap
                        sx={{
                          textDecoration: item.isCompleted ? "line-through" : "none",
                          opacity: item.isCompleted ? 0.6 : 1,
                        }}
                      >
                        {item.isCompleted ? "☑" : "☐"} {item.title || "Untitled"}
                      </Typography>
                    ))}
                  </Box>
                )}

                <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, mt: 0.5, [desktopQuery]: { flexWrap: "wrap" } }}>
                  <Typography variant="caption" color="text.secondary">
                    {formatTimestamp(note.updatedAt)}
                  </Typography>
                  <Box sx={{ display: "flex", gap: 0.5, alignItems: "center", ml: "auto" }}>
                    {isSharedNote(note) && (
                      <Avatar
                        src={`https://api.dicebear.com/9.x/shapes/svg?seed=${note.creatorID}`}
                        sx={{ width: 20, height: 20 }}
                      />
                    )}
                    {!isSharedNote(note) && sharedByMeNoteIDs.has(note.recordID) && (
                      <Avatar
                        src={`https://api.dicebear.com/9.x/shapes/svg?seed=${sharedByMeNoteUserMap.get(note.recordID) || ''}`}
                        sx={{ width: 20, height: 20 }}
                      />
                    )}
                    {!isSharedNote(note) && !sharedByMeNoteIDs.has(note.recordID) && note.projectID && sharedProjectIDs.has(note.projectID) && (
                      <Avatar
                        src={`https://api.dicebear.com/9.x/shapes/svg?seed=${sharedByMeProjectUserMap.get(note.projectID) || note.projectID}`}
                        sx={{ width: 20, height: 20 }}
                      />
                    )}
                    {note.projectID && projectNameMap.has(note.projectID) && (
                      <Chip
                        label={projectNameMap.get(note.projectID)}
                        size="small"
                        variant="outlined"
                        sx={{ height: 20, fontSize: "0.65rem", [desktopQuery]: { maxWidth: 145 } }}
                      />
                    )}
                  </Box>
                </Box>
              </Box>
            </Box>
          </Paper>
        );
      })}
    </Stack>
  );

  const toggleProjectFilter = (projectID: string) => {
    setSelectedProjectIDs((prev) => {
      const next = new Set(prev);
      if (next.has(projectID)) {
        next.delete(projectID);
      } else {
        next.add(projectID);
      }
      return next;
    });
  };

  // Key that changes when project filter changes, triggering a crossfade
  const filterKey = React.useMemo(
    () => [...selectedProjectIDs].sort().join(",") || "all",
    [selectedProjectIDs]
  );

  const showProjectPanel = desktop && !selectedNoteID && sortedProjects.length > 0;
  const pinnedNotes = desktop && !selectedNoteID ? filteredActiveNotes.filter(note => note.pinned) : [];
  const recentNotes = pinnedNotes.length > 0 ? filteredActiveNotes.filter(note => !note.pinned) : [];
  const searchField = (
    <TextField
      size="small"
      placeholder="Search notes..."
      value={searchQuery}
      onChange={(e) => setSearchQuery(e.target.value)}
      fullWidth
      sx={{ mb: desktop ? 0 : 2, ...desktopSearchSx }}
      slotProps={{
        htmlInput: desktop ? { 'aria-label': 'Search notes' } : undefined,
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon fontSize="small" color="action" />
            </InputAdornment>
          ),
          endAdornment: searchQuery ? (
            <InputAdornment position="end">
              <IconButton
                size="small"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
              >
                <ClearIcon fontSize="small" />
              </IconButton>
            </InputAdornment>
          ) : null,
        },
      }}
    />
  );

  return (
    <Box sx={collectionSx}>
      {desktop ? (
        <>
          <DesktopCollectionBar
            search={searchField}
            action={<CreateButton label="New note" onClick={handleCreateNote} />}
          />
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {filteredActiveNotes.length} active · {filteredArchivedNotes.length} archived
          </Typography>
        </>
      ) : searchField}

      {!showProjectPanel && sortedProjects.length > 0 && (
        <Box
          sx={{
            display: "flex",
            gap: 1,
            overflowX: "auto",
            [desktopQuery]: { flexWrap: 'wrap', overflowX: 'visible', '& .MuiChip-root': { maxWidth: '100%' } },
            pb: 1,
            mb: 1.5,
            "&::-webkit-scrollbar": { display: "none" },
            scrollbarWidth: "none",
          }}
        >
          {sortedProjects.map((project) => {
            const count = activeNotes.filter((n) => n.projectID === project.recordID).length;
            return (
              <Chip
                key={project.recordID}
                label={`${project.name} (${count})`}
                variant={selectedProjectIDs.has(project.recordID) ? "filled" : "outlined"}
                color={selectedProjectIDs.has(project.recordID) ? "primary" : "default"}
                aria-pressed={desktop ? selectedProjectIDs.has(project.recordID) : undefined}
                onClick={() => toggleProjectFilter(project.recordID)}
                sx={{ flexShrink: 0 }}
              />
            );
          })}
        </Box>
      )}

      <Box sx={showProjectPanel ? {
        display: 'grid', gridTemplateColumns: 'minmax(168px, 216px) minmax(0, 1fr)',
        gap: 2, alignItems: 'start',
      } : { display: 'contents' }}>
        {showProjectPanel && (
          <Paper component="section" aria-label="Project filters" variant="outlined" sx={{
            minWidth: 0, borderRadius: '12px', p: 1,
            position: 'sticky', top: desktopPaneInset,
            maxHeight: `calc(100dvh - ${desktopPaneInset} - 16px)`, overflowY: 'auto',
          }}>
            <Typography component="h2" variant="subtitle2" sx={{
              display: 'flex', alignItems: 'center', gap: 0.75, px: 1, py: 1,
              fontWeight: 700, color: 'text.secondary',
            }}>
              <FilterListIcon fontSize="small" />Filter by project
            </Typography>
            <ListItemButton
              selected={selectedProjectIDs.size === 0}
              aria-pressed={selectedProjectIDs.size === 0}
              onClick={() => setSelectedProjectIDs(new Set())}
              sx={{ borderRadius: '8px', minHeight: 38, gap: 1, px: 1.25 }}
            >
              <Typography variant="body2" sx={{ fontWeight: 600 }}>All projects</Typography>
            </ListItemButton>
            {sortedProjects.map(project => {
              const selected = selectedProjectIDs.has(project.recordID);
              return (
                <ListItemButton
                  key={project.recordID}
                  selected={selected}
                  aria-pressed={selected}
                  onClick={() => toggleProjectFilter(project.recordID)}
                  sx={{ borderRadius: '8px', minHeight: 38, gap: 1, px: 1.25 }}
                >
                  <FolderIcon fontSize="small" color="action" />
                  <Typography variant="body2" noWrap title={project.name}>{project.name}</Typography>
                  <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto', fontVariantNumeric: 'tabular-nums' }}>
                    {activeNotes.filter(note => note.projectID === project.recordID).length}
                  </Typography>
                </ListItemButton>
              );
            })}
          </Paper>
        )}

        <Box sx={showProjectPanel ? { minWidth: 0 } : { display: 'contents' }}>
          {loading && filteredActiveNotes.length === 0 ? (
            <Box sx={{ display: "flex", justifyContent: "center", mt: 4 }}>
              <CircularProgress />
            </Box>
          ) : filteredActiveNotes.length === 0 &&
            filteredArchivedNotes.length === 0 ? desktop ? (
            <DesktopEmptyState icon={<NoteOutlinedIcon />}
              title={searchQuery.trim() || selectedProjectIDs.size ? "No matching notes" : "No notes yet"}
              description={searchQuery.trim() || selectedProjectIDs.size ? "Try another search or project filter." : "Create a note or checklist to get started."}
            />
          ) : (
            <Typography variant="body1" color="text.secondary" sx={{ mt: 2 }}>
              {searchQuery.trim()
                ? "No notes match your search."
                : "No notes yet. Tap + to create one."}
            </Typography>
          ) : (
            <>
              {filteredActiveNotes.length > 0 && (
                <Fade key={filterKey} in timeout={300}>
                  <div>
                    {pinnedNotes.length > 0 ? (
                      <Stack spacing={2.5}>
                        <Box component="section" aria-label="Pinned notes">
                          <Typography component="h2" variant="subtitle2" sx={{ mb: 1, fontWeight: 700 }}>
                            Pinned
                          </Typography>
                          {renderNoteGrid(pinnedNotes)}
                        </Box>
                        {recentNotes.length > 0 && (
                          <Box component="section" aria-label="Recently edited notes">
                            <Typography component="h2" variant="subtitle2" sx={{ mb: 1, fontWeight: 700 }}>
                              Recently edited
                            </Typography>
                            {renderNoteGrid(recentNotes)}
                          </Box>
                        )}
                      </Stack>
                    ) : renderNoteGrid(filteredActiveNotes)}
                  </div>
                </Fade>
              )}

              {filteredArchivedNotes.length > 0 && (
                <>
                  <Box
                    component={desktop ? 'button' : 'div'}
                    type={desktop ? 'button' : undefined}
                    aria-expanded={desktop ? archivedExpanded : undefined}
                    onClick={() => setArchivedExpanded(!archivedExpanded)}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      cursor: "pointer",
                      mt: filteredActiveNotes.length > 0 ? 2 : 0,
                      [desktopQuery]: { bgcolor: 'transparent', border: 0, color: 'text.secondary', font: 'inherit' },
                      mb: 1,
                      px: 1,
                      py: 0.5,
                      borderRadius: 1,
                      "&:hover": { bgcolor: "action.hover" },
                    }}
                  >
                    {archivedExpanded ? (
                      <ExpandLessIcon fontSize="small" />
                    ) : (
                      <ExpandMoreIcon fontSize="small" />
                    )}
                    <Typography
                      component={desktop ? 'span' : 'p'}
                      variant="body2"
                      color="text.secondary"
                      sx={{ ml: 0.5 }}
                    >
                      Archived ({filteredArchivedNotes.length})
                    </Typography>
                  </Box>
                  <Collapse in={archivedExpanded}>
                    {renderNoteGrid(filteredArchivedNotes)}
                  </Collapse>
                </>
              )}
            </>
          )}
        </Box>
      </Box>

      <Fab
        color="primary"
        aria-label="Create new note"
        onClick={handleCreateNote}
        sx={{
          position: "fixed",
          bottom: 88,
          [desktopQuery]: { display: "none" },
          right: 24,
        }}
      >
        <AddIcon />
      </Fab>
    </Box>
  );
}
