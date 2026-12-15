import { useDesktopLayout } from '../lib/useDesktopLayout';
import { DetailBackButton } from './desktop/DetailControls';
import SharingDetails from './desktop/SharingDetails';
import React, { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Checkbox from "@mui/material/Checkbox";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import MenuItem from "@mui/material/MenuItem";
import Autocomplete from "@mui/material/Autocomplete";
import Alert from "@mui/material/Alert";
import Paper from "@mui/material/Paper";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogActions from "@mui/material/DialogActions";
import CircularProgress from "@mui/material/CircularProgress";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import DeleteIcon from "@mui/icons-material/Delete";
import CloseIcon from "@mui/icons-material/Close";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import AddIcon from "@mui/icons-material/Add";
import KeyboardArrowUpIcon from "@mui/icons-material/KeyboardArrowUp";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ReplayIcon from "@mui/icons-material/Replay";
import Grid from "@mui/material/Grid";
import Menu from "@mui/material/Menu";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { TimePicker } from "@mui/x-date-pickers/TimePicker";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import dayjs from "dayjs";
import type { Theme } from "@mui/material/styles";

import { useTaskStore, recurringSpawnConfirmation } from '@simpletracker/core';
import { useProjectStore } from '@simpletracker/core';
import { dialogPaperStyles, useGlobalStore } from "../store/globalStore";
import { useOfflineStore } from '@simpletracker/core';
import { validateTaskTitle } from '@simpletracker/core';
import { isSharedItem } from '@simpletracker/core';
import { supabase } from "../lib/supabase";
import type { Task, Subtask, ProjectShared, NoteShared } from '@simpletracker/core';

interface TaskDetailPageProps {
  /** When provided, use this id instead of the route param (when hosted by another view). */
  id?: string;
  /** When provided, called instead of router back navigation (when hosted by another view). */
  onBack?: () => void;
  backLabel?: string;
}

export default function TaskDetailPage({ id: idProp, onBack, backLabel = 'Back' }: TaskDetailPageProps = {}) {
  const desktop = useDesktopLayout();
  const params = useParams<{ id: string }>();
  const id = idProp ?? params.id;
  const navigate = useNavigate();
  // Close the detail view: use the provided callback or router back (full page).
  const closeDetail = useCallback(() => {
    if (onBack) {
      onBack();
    } else {
      navigate(-1);
    }
  }, [onBack, navigate]);

  const tasks = useTaskStore((s) => s.tasks);
  const subtasks = useTaskStore((s) => s.subtasks);
  const updateTask = useTaskStore((s) => s.updateTask);
  const completeTask = useTaskStore((s) => s.completeTask);
  const reopenTask = useTaskStore((s) => s.reopenTask);
  const deleteTask = useTaskStore((s) => s.deleteTask);
  const fetchSubtasks = useTaskStore((s) => s.fetchSubtasks);
  const addSubtask = useTaskStore((s) => s.addSubtask);
  const toggleSubtask = useTaskStore((s) => s.toggleSubtask);
  const deleteSubtask = useTaskStore((s) => s.deleteSubtask);
  const updateSubtaskTitle = useTaskStore((s) => s.updateSubtaskTitle);
  const storeError = useTaskStore((s) => s.error);

  const projects = useProjectStore((s) => s.projects);
  const currentUser = useGlobalStore((s) => s.currentUser);
  const setSnackText = useGlobalStore((s) => s.setSnackBarText);
  const setSnackSev = useGlobalStore((s) => s.setSnackBarSeverity);
  const setSnackOpen = useGlobalStore((s) => s.setSnackBarOpen);
  const setSnackAction = useGlobalStore((s) => s.setSnackBarAction);
  const isOnline = useOfflineStore((s) => s.isOnline);

  const [task, setTask] = useState<Task | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [dueDate, setDueDate] = useState<dayjs.Dayjs | null>(null);
  const [dueTime, setDueTime] = useState<dayjs.Dayjs | null>(null);
  const [projectID, setProjectID] = useState<string | null>(null);
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceInterval, setRecurrenceInterval] = useState<number>(1);
  const [recurrenceUnit, setRecurrenceUnit] = useState<
    "minutes" | "hours" | "days" | "weeks" | "months"
  >("days");
  const [recurrenceAnchor, setRecurrenceAnchor] = useState<
    "due_date" | "completed_date"
  >("due_date");

  const [titleError, setTitleError] = useState<string | null>(null);
  const [subtaskError, setSubtaskError] = useState<string | null>(null);
  const [focusedSubtaskId, setFocusedSubtaskId] = useState<string | null>(null);
  const [selectedSubtaskId, setSelectedSubtaskId] = useState<string | null>(
    null,
  );
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [abandonDialogOpen, setAbandonDialogOpen] = useState(false);
  const [menuAnchorEl, setMenuAnchorEl] = useState<null | HTMLElement>(null);
  const menuOpen = Boolean(menuAnchorEl);
  const [loading, setLoading] = useState(true);
  const [isShared, setIsShared] = useState(false);
  const [offlineMessage, setOfflineMessage] = useState<string | null>(null);

  const isCreator = task?.creatorID === currentUser.recordID;
  const taskSubtasks = id ? subtasks[id] || [] : [];

  // Load task data
  useEffect(() => {
    if (!id) return;

    // Read directly from the synced observable (source of truth) so a task
    // created moments ago is found even before the rAF bridge projects it into
    // the `tasks` array — this is what previously caused a spurious
    // "Task not found" after creating a task and navigating to it.
    const foundTask = useTaskStore.getState().getTaskById(id);
    if (foundTask) {
      loadTaskData(foundTask);
      setLoading(false);
    } else {
      // Task not in local state, try fetching from server
      fetchTaskFromServer(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Fetch subtasks when task is loaded
  useEffect(() => {
    if (id) {
      fetchSubtasks(id);
    }
  }, [id]);

  // Check if item is shared
  useEffect(() => {
    if (!task) return;
    checkIfShared(task);
  }, [task, currentUser.recordID]);

  const checkIfShared = async (t: Task) => {
    try {
      // Fetch project shares to determine if item is shared
      let projectShares: ProjectShared[] = [];
      if (t.projectID) {
        const { data } = await supabase
          .from("task_projects_shared")
          .select("*")
          .eq("projectID", t.projectID);
        projectShares = (data || []) as ProjectShared[];
      }

      const noteShares: NoteShared[] = []; // Tasks don't have direct note shares
      const shared = isSharedItem(
        t,
        currentUser.recordID,
        noteShares,
        projectShares,
      );
      setIsShared(shared);

      // If shared and offline, show message
      if (shared && !isOnline) {
        setOfflineMessage(
          "Shared items require an internet connection to view and edit.",
        );
      } else {
        setOfflineMessage(null);
      }
    } catch {
      // If we can't check, assume not shared
      setIsShared(false);
    }
  };

  const fetchTaskFromServer = async (taskId: string) => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("tasks")
        .select("*")
        .eq("recordID", taskId)
        .single();

      if (error || !data) {
        setNetworkError("Task not found");
        setLoading(false);
        return;
      }

      const fetchedTask = data as Task;
      loadTaskData(fetchedTask);
    } catch (err: any) {
      setNetworkError(err.message || "Failed to load task");
    } finally {
      setLoading(false);
    }
  };

  const loadTaskData = (t: Task) => {
    setTask(t);
    setTitle(t.title);
    setBody(t.body);
    setDueDate(t.dueDate ? dayjs(t.dueDate) : null);
    // Set time only if the stored timestamp has a non-midnight time component
    if (t.dueDate) {
      const d = dayjs(t.dueDate);
      if (d.hour() !== 0 || d.minute() !== 0) {
        setDueTime(d);
      } else {
        setDueTime(null);
      }
    } else {
      setDueTime(null);
    }
    setProjectID(t.projectID);
    setIsRecurring(t.isRecurring);
    setRecurrenceInterval(t.recurrenceInterval || 1);
    setRecurrenceUnit(t.recurrenceUnit || "days");
    setRecurrenceAnchor(t.recurrenceAnchor || "due_date");
  };

  // Debounced save for title
  const saveTitle = useCallback(
    async (newTitle: string) => {
      if (!id) return;
      // Allow empty title (for new blank tasks) — just skip validation
      if (newTitle.trim().length === 0) {
        setTitleError(null);
        return;
      }
      const validation = validateTaskTitle(newTitle);
      if (!validation.valid) {
        setTitleError(validation.error || "Invalid title");
        return;
      }
      setTitleError(null);
      const success = await updateTask(id, { title: newTitle });
      if (!success) {
        setNetworkError("Failed to save title");
      } else {
        setNetworkError(null);
      }
    },
    [id, updateTask],
  );

  // Debounced save for body
  const saveBody = useCallback(
    async (newBody: string) => {
      if (!id) return;
      const success = await updateTask(id, { body: newBody });
      if (!success) {
        setNetworkError("Failed to save body");
      } else {
        setNetworkError(null);
      }
    },
    [id, updateTask],
  );

  // Use debounce effect for title
  useEffect(() => {
    if (!task || title === task.title) return;
    const timer = setTimeout(() => saveTitle(title), 1200);
    return () => clearTimeout(timer);
  }, [title, task?.title]);

  // Use debounce effect for body
  useEffect(() => {
    if (!task || body === task.body) return;
    const timer = setTimeout(() => saveBody(body), 1200);
    return () => clearTimeout(timer);
  }, [body, task?.body]);

  // Refs to hold latest values for flush without causing effect re-runs
  const titleRef = useRef(title);
  const bodyRef = useRef(body);
  const taskRef = useRef(task);
  titleRef.current = title;
  bodyRef.current = body;
  taskRef.current = task;

  // Flush any pending title/body saves immediately (on unmount or back navigation)
  const flushPendingSaves = useCallback(async () => {
    if (!id || !taskRef.current) return;
    if (
      titleRef.current !== taskRef.current.title &&
      titleRef.current.trim().length > 0
    ) {
      await saveTitle(titleRef.current);
    }
    if (bodyRef.current !== taskRef.current.body) {
      await saveBody(bodyRef.current);
    }
  }, [id, saveTitle, saveBody]);

  // Flush on unmount only
  useEffect(() => {
    return () => {
      flushPendingSaves();
    };
  }, [flushPendingSaves]);

  const handleDueDateChange = async (newDate: dayjs.Dayjs | null) => {
    if (!id) return;
    setDueDate(newDate);
    let dueDateValue: number | null = null;
    if (newDate) {
      // Combine with existing time if set
      if (dueTime) {
        dueDateValue = newDate.hour(dueTime.hour()).minute(dueTime.minute()).second(0).millisecond(0).valueOf();
      } else {
        dueDateValue = newDate.startOf('day').valueOf();
      }
    } else {
      // Clearing the date also clears time
      setDueTime(null);
    }
    const success = await updateTask(id, { dueDate: dueDateValue });
    if (!success) {
      setNetworkError("Failed to save due date");
    } else {
      setNetworkError(null);
    }
  };

  const handleDueTimeChange = async (newTime: dayjs.Dayjs | null) => {
    if (!id || !dueDate) return;
    setDueTime(newTime);
    let dueDateValue: number;
    if (newTime) {
      dueDateValue = dueDate.hour(newTime.hour()).minute(newTime.minute()).second(0).millisecond(0).valueOf();
    } else {
      // Clearing time resets to midnight
      dueDateValue = dueDate.startOf('day').valueOf();
      // If recurrence unit was time-based, reset to "days"
      if (recurrenceUnit === "minutes" || recurrenceUnit === "hours") {
        setRecurrenceUnit("days");
        await updateTask(id, { recurrenceUnit: "days" });
      }
    }
    const success = await updateTask(id, { dueDate: dueDateValue });
    if (!success) {
      setNetworkError("Failed to save due time");
    } else {
      setNetworkError(null);
    }
  };

  const handleProjectChange = async (newProjectID: string) => {
    if (!id) return;
    const value = newProjectID === "" ? null : newProjectID;
    setProjectID(value);
    const success = await updateTask(id, { projectID: value });
    if (!success) {
      setNetworkError("Failed to save project assignment");
    } else {
      setNetworkError(null);
    }
  };

  const handleCompleteReopen = async () => {
    if (!id || !task) return;
    let success: boolean;
    let spawnedTask: Task | undefined;
    if (task.status === "open") {
      const result = await completeTask(id);
      success = result.success;
      spawnedTask = result.spawnedTask;
    } else {
      success = await reopenTask(id);
    }
    if (!success) {
      setNetworkError("Failed to update task status");
    } else {
      setNetworkError(null);
      if (task.status === "open") {
        setSnackSev('success');
        setSnackText(
          spawnedTask
            ? `"${task.title || 'Task'}" completed — ${recurringSpawnConfirmation(spawnedTask.dueDate)}`
            : `"${task.title || 'Task'}" completed`
        );
        setSnackAction(() => { reopenTask(id); });
        setSnackOpen(true);
        closeDetail();
      } else {
        setTask({
          ...task,
          status: "open",
        });
      }
    }
  };

  const handleRecurrenceToggle = async (checked: boolean) => {
    if (!id) return;
    setIsRecurring(checked);
    const success = await updateTask(id, {
      isRecurring: checked,
      recurrenceInterval: checked ? recurrenceInterval : null,
      recurrenceUnit: checked ? recurrenceUnit : null,
      recurrenceAnchor: checked ? recurrenceAnchor : "due_date",
    });
    if (!success) {
      setNetworkError("Failed to save recurrence settings");
    } else {
      setNetworkError(null);
    }
  };

  const handleRecurrenceIntervalChange = async (value: string) => {
    if (!id) return;
    const num = parseInt(value, 10);
    if (isNaN(num) || num < 1 || num > 365) return;
    setRecurrenceInterval(num);
    const success = await updateTask(id, { recurrenceInterval: num });
    if (!success) {
      setNetworkError("Failed to save recurrence interval");
    } else {
      setNetworkError(null);
    }
  };

  const handleRecurrenceUnitChange = async (
    value: "minutes" | "hours" | "days" | "weeks" | "months",
  ) => {
    if (!id) return;
    setRecurrenceUnit(value);
    const success = await updateTask(id, { recurrenceUnit: value });
    if (!success) {
      setNetworkError("Failed to save recurrence unit");
    } else {
      setNetworkError(null);
    }
  };

  const handleRecurrenceAnchorChange = async (
    value: "due_date" | "completed_date",
  ) => {
    if (!id) return;
    setRecurrenceAnchor(value);
    const success = await updateTask(id, { recurrenceAnchor: value });
    if (!success) {
      setNetworkError("Failed to save recurrence anchor");
    } else {
      setNetworkError(null);
    }
  };

  const handleAddSubtask = async () => {
    if (!id) return;
    setSubtaskError(null);
    const result = await addSubtask(id, "");
    if (result) {
      setFocusedSubtaskId(result.recordID);
    } else {
      setSubtaskError(storeError || "Failed to add subtask");
    }
  };

  const handleToggleSubtask = async (subtaskID: string) => {
    const success = await toggleSubtask(subtaskID);
    if (!success) {
      setNetworkError("Failed to toggle subtask");
    }
  };

  const handleDeleteSubtask = async (subtaskID: string) => {
    const success = await deleteSubtask(subtaskID);
    if (!success) {
      setNetworkError("Failed to delete subtask");
    }
  };

  const handleDelete = async () => {
    if (!id) return;
    setDeleteDialogOpen(false);
    const success = await deleteTask(id);
    if (success) {
      closeDetail();
    } else {
      setNetworkError("Failed to delete task");
    }
  };

  const isTaskBlank = () => {
    return title.trim().length === 0 && body.trim().length === 0;
  };

  const handleBack = async () => {
    await flushPendingSaves();
    if (isTaskBlank()) {
      handleAbandonDelete();
    } else {
      closeDetail();
    }
  };

  const handleAbandonDelete = () => {
    if (!id) return;
    // Navigate immediately to avoid glitch where the task briefly appears on the list
    setSnackText('Empty task discarded');
    setSnackSev('info');
    setSnackOpen(true);
    closeDetail();
    // Fire-and-forget: store already removes the task optimistically
    deleteTask(id);
  };

  // Show loading state — return null to avoid flashing UI for the common case
  // where the task is found in the local store within a single frame.
  if (loading) {
    return null;
  }

  // Show offline message for shared items
  if (offlineMessage) {
    return (
      <Box sx={{ p: 2 }}>
        <IconButton
          onClick={closeDetail}
          aria-label={backLabel}
          sx={{ mb: 1 }}
        >
          <ArrowBackIcon />
        </IconButton>
        <Alert severity="warning">{offlineMessage}</Alert>
      </Box>
    );
  }

  // Task not found
  if (!task && !loading) {
    return (
      <Box sx={{ p: 2 }}>
        <IconButton
          onClick={closeDetail}
          aria-label={backLabel}
          sx={{ mb: 1 }}
        >
          <ArrowBackIcon />
        </IconButton>
        <Alert severity="error">{networkError || "Task not found"}</Alert>
      </Box>
    );
  }

  if (!task) return null;

  // Conditional due-date status color, mirroring the task list chips:
  // overdue -> error, today -> warning, otherwise no emphasis.
  const dueDateStatusColor = ((): "warning" | "error" | null => {
    if (!dueDate) return null;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const date = dueDate.toDate();
    const dateOnly = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const diffDays = Math.round(
      (dateOnly.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
    );
    if (diffDays < 0) return "error";
    if (diffDays === 0) return "warning";
    return null;
  })();

  // Status-based outline styling for the due date/time fields.
  const dueDateStatusSx = dueDateStatusColor
    ? {
      // MUI X v8 pickers render their own PickersOutlinedInput, so the outline
      // element is .MuiPickersOutlinedInput-notchedOutline (not MuiOutlinedInput).
      "& .MuiPickersOutlinedInput-notchedOutline": {
        borderColor: (theme: Theme) => theme.palette[dueDateStatusColor].main,
        borderWidth: 2,
      },
      "& .MuiPickersOutlinedInput-root:hover .MuiPickersOutlinedInput-notchedOutline": {
        borderColor: (theme: Theme) => theme.palette[dueDateStatusColor].main,
      },
      "& .MuiPickersOutlinedInput-root.Mui-focused .MuiPickersOutlinedInput-notchedOutline": {
        borderColor: (theme: Theme) => theme.palette[dueDateStatusColor].main,
      },
      // Match the label color to the outline, including when focused.
      "& .MuiInputLabel-root, & .MuiInputLabel-root.Mui-focused": {
        color: (theme: Theme) => theme.palette[dueDateStatusColor].main,
      },
    }
    : undefined;

  // Only color the Due Time field once an actual time has been entered.
  const dueTimeStatusSx = dueTime ? dueDateStatusSx : undefined;

  // Hosted details fill the available width.
  const embedded = idProp != null;

  const projectField = (
    <Autocomplete
      size="small"
      options={projects}
      getOptionLabel={(option) => option.name}
      value={projects.find((p) => p.recordID === projectID) || null}
      onChange={(_, newValue) => handleProjectChange(newValue?.recordID || "")}
      disabled={isShared && !isOnline}
      sx={{ flex: 1, minWidth: 0 }}
      renderInput={(params) => (
        <TextField {...params} label={desktop ? "Project" : undefined} placeholder={desktop ? "No project" : "Project"} variant="outlined" />
      )}
    />
  );
  const taskFields = (
    <>
      {/* Title input */}
      <TextField
        fullWidth
        multiline
        variant="standard"
        placeholder="Untitled"
        value={title}
        onChange={(e) => {
          const val = e.target.value;
          if (val.length <= 255) {
            setTitle(val);
            const validation = validateTaskTitle(val);
            setTitleError(validation.valid ? null : validation.error || null);
          }
        }}
        autoFocus={task.title.trim().length === 0}
        error={!!titleError}
        helperText={titleError || undefined}
        slotProps={{ htmlInput: desktop ? { 'aria-label': 'Task title' } : undefined }}
        sx={{
          mt: desktop ? 0 : 2,
          mb: desktop ? 2.5 : 1,
          ...(desktop ? {
            "& .MuiInputBase-root": {
              fontSize: "clamp(1.65rem, 2.8vw, 2.25rem)", lineHeight: 1.25, fontWeight: 700, letterSpacing: "-0.035em",
            },
            "& textarea": { overflowWrap: "anywhere" },
          } : {
            "& .MuiInput-input": { fontSize: "1.5rem", fontWeight: 500 },
          }),
        }}
        disabled={isShared && !isOnline}
      />

      {/* Body textarea */}
      <TextField
        fullWidth
        placeholder="Add a description..."
        label={desktop ? "Description" : undefined}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        multiline
        minRows={3}
        maxRows={10}
        sx={{
          mb: 2,
          mt: 1,
          "& .MuiInput-underline:before": { display: "none" },
          "& .MuiInput-underline:after": { display: "none" },
        }}
        variant={desktop ? "outlined" : "standard"}
        disabled={isShared && !isOnline}
      />
    </>
  );
  const scheduleFields = (
    <>
      {/* Due date and time */}
      <Grid container spacing={2} sx={{
        mb: 2,
        '@container (max-width: 500px)': { '& > .MuiGrid-root': { width: '100%' } },
      }}>
        <Grid size={{ xs: 12, sm: 6 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
            <IconButton
              size="small"
              onClick={() => handleDueDateChange(dueDate ? dueDate.subtract(1, "day") : dayjs().subtract(1, "day"))}
              disabled={isShared && !isOnline}
              aria-label="Decrease due date by one day"
            >
              <KeyboardArrowDownIcon />
            </IconButton>
            <DatePicker
              label="Due Date"
              value={dueDate}
              onChange={handleDueDateChange}
              closeOnSelect
              slotProps={{
                textField: { fullWidth: true, size: "small", sx: dueDateStatusSx },
                field: { clearable: true },
                actionBar: { actions: ['today', 'clear'] },
              }}
              disabled={isShared && !isOnline}
            />
            <IconButton
              size="small"
              onClick={() => handleDueDateChange(dueDate ? dueDate.add(1, "day") : dayjs().add(1, "day"))}
              disabled={isShared && !isOnline}
              aria-label="Increase due date by one day"
            >
              <KeyboardArrowUpIcon />
            </IconButton>
          </Box>
        </Grid>
        {dueDate && (
          <Grid size={{ xs: 12, sm: 6 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
              <IconButton
                size="small"
                onClick={() => handleDueTimeChange(dueTime ? dueTime.subtract(1, "hour") : dayjs().startOf("hour").subtract(1, "hour"))}
                disabled={(isShared && !isOnline) || !dueDate}
                aria-label="Decrease due time by one hour"
              >
                <KeyboardArrowDownIcon />
              </IconButton>
              <TimePicker
                label="Due Time"
                value={dueTime}
                onChange={handleDueTimeChange}
                slotProps={{
                  textField: { fullWidth: true, size: "small", sx: dueTimeStatusSx },
                  field: { clearable: true },
                }}
                disabled={(isShared && !isOnline) || !dueDate}
              />
              <IconButton
                size="small"
                onClick={() => handleDueTimeChange(dueTime ? dueTime.add(1, "hour") : dayjs().startOf("hour").add(1, "hour"))}
                disabled={(isShared && !isOnline) || !dueDate}
                aria-label="Increase due time by one hour"
              >
                <KeyboardArrowUpIcon />
              </IconButton>
            </Box>
          </Grid>
        )}
      </Grid>

      {/* Recurrence settings */}
      {dueDate && (
        <Paper variant="outlined" sx={desktop ? {
          p: 0, mt: 2, pt: 2, bgcolor: "transparent", border: 0, borderTop: 1, borderColor: "divider", borderRadius: 0,
          '& .MuiToggleButtonGroup-root .MuiToggleButton-root': { minWidth: 0, px: 0.75 },
        } : { p: 2, mt: 2, mb: 2, borderRadius: 2 }}>
          <ToggleButton
            value="recurring"
            selected={isRecurring}
            onChange={() => handleRecurrenceToggle(!isRecurring)}
            disabled={isShared && !isOnline}
            size="small"
            sx={{ textTransform: "none", gap: 0.5 }}
          >
            <Checkbox checked={isRecurring} size="small" sx={{ p: 0 }} tabIndex={-1} />
            Recurring
          </ToggleButton>

          {isRecurring && (
            <Grid container spacing={2} sx={{
              alignItems: "center",
              mt: 1,
              '@container (max-width: 500px)': { '& > .MuiGrid-root': { width: '100%' } },
            }}>
              <Grid size={{ xs: 12, sm: 4 }}>
                <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: "block" }}>
                  Interval
                </Typography>
                <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                  <IconButton
                    size="small"
                    onClick={() => {
                      if (recurrenceInterval > 1) handleRecurrenceIntervalChange(String(recurrenceInterval - 1));
                    }}
                    disabled={(isShared && !isOnline) || recurrenceInterval <= 1}
                    aria-label="Decrease interval"
                  >
                    <KeyboardArrowDownIcon />
                  </IconButton>
                  <Typography variant="h6" sx={{ minWidth: 32, textAlign: "center" }}>
                    {recurrenceInterval}
                  </Typography>
                  <IconButton
                    size="small"
                    onClick={() => {
                      if (recurrenceInterval < 365) handleRecurrenceIntervalChange(String(recurrenceInterval + 1));
                    }}
                    disabled={(isShared && !isOnline) || recurrenceInterval >= 365}
                    aria-label="Increase interval"
                  >
                    <KeyboardArrowUpIcon />
                  </IconButton>
                </Box>
              </Grid>
              <Grid size={{ xs: 12, sm: dueTime ? 8 : 4 }}>
                <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: "block" }}>
                  Unit
                </Typography>
                <ToggleButtonGroup
                  value={recurrenceUnit}
                  exclusive
                  onChange={(_, val) => { if (val) handleRecurrenceUnitChange(val); }}
                  size="small"
                  fullWidth
                  disabled={isShared && !isOnline}
                >
                  {dueTime && <ToggleButton value="minutes">Mins</ToggleButton>}
                  {dueTime && <ToggleButton value="hours">Hours</ToggleButton>}
                  <ToggleButton value="days">Days</ToggleButton>
                  <ToggleButton value="weeks">Weeks</ToggleButton>
                  <ToggleButton value="months">Months</ToggleButton>
                </ToggleButtonGroup>
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: "block" }}>
                  Repeated from
                </Typography>
                <ToggleButtonGroup
                  value={recurrenceAnchor}
                  exclusive
                  onChange={(_, val) => { if (val) handleRecurrenceAnchorChange(val); }}
                  size="small"
                  fullWidth
                  disabled={isShared && !isOnline}
                >
                  <ToggleButton value="due_date">Due</ToggleButton>
                  <ToggleButton value="completed_date">Completed</ToggleButton>
                </ToggleButtonGroup>
              </Grid>
            </Grid>
          )}
        </Paper>
      )}
    </>
  );
  const subtaskList = (
    <>
      {/* Subtasks section */}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Box sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
          <Typography component={desktop ? "h2" : "h6"} variant="h6">Subtasks</Typography>
          <Typography variant="caption" color="textSecondary">
            ({taskSubtasks.filter((st) => st.isCompleted).length}/{taskSubtasks.length})
          </Typography>
        </Box>
        {taskSubtasks.length < 50 && (
          desktop ? (
            <Button size="small" startIcon={<AddIcon />} onClick={handleAddSubtask} disabled={isShared && !isOnline}>
              Add subtask
            </Button>
          ) : (
            <IconButton size="small" onClick={handleAddSubtask} disabled={isShared && !isOnline} aria-label="Add subtask">
              <AddIcon />
            </IconButton>
          )
        )}
      </Box>

      <List dense>
        {taskSubtasks.map((st: Subtask) => (
          <ListItem
            key={st.recordID}
            disablePadding
            sx={{ display: "flex", alignItems: "center" }}
          >
            <ListItemIcon sx={{ minWidth: 36 }}>
              <Checkbox
                edge="start"
                checked={st.isCompleted}
                onChange={() => handleToggleSubtask(st.recordID)}
                disabled={isShared && !isOnline}
              />
            </ListItemIcon>
            <TextField
              variant="standard"
              fullWidth
              multiline
              inputRef={(el) => {
                if (el && st.recordID === focusedSubtaskId) {
                  el.focus();
                  setFocusedSubtaskId(null);
                }
              }}
              onFocus={() => {
                setSelectedSubtaskId(st.recordID);
              }}
              onBlur={() => {
                if (selectedSubtaskId === st.recordID)
                  setSelectedSubtaskId(null);
              }}
              value={st.title}
              onChange={(e) =>
                updateSubtaskTitle(st.recordID, e.target.value)
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleAddSubtask();
                }
              }}
              disabled={isShared && !isOnline}
              slotProps={{ htmlInput: { maxLength: 255 } }}
              sx={{
                flex: 1,
                minWidth: 0,
                "& .MuiInput-input": {
                  py: 0.5,
                  textDecoration: st.isCompleted ? "line-through" : "none",
                  opacity: st.isCompleted ? 0.6 : 1,
                },
              }}
            />
            {isCreator && selectedSubtaskId === st.recordID && (
              <IconButton
                aria-label="delete subtask"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleDeleteSubtask(st.recordID)}
                size="small"
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            )}
          </ListItem>
        ))}
      </List>
    </>
  );
  const completionButton = (
    <Button
      fullWidth={!desktop}
      variant="contained"
      color={task.status === "open" ? "success" : "warning"}
      onClick={handleCompleteReopen}
      disabled={isShared && !isOnline}
      startIcon={task.status === "open" ? <CheckCircleIcon /> : <ReplayIcon />}
      sx={desktop ? { whiteSpace: "nowrap" } : { mt: 3, mb: 2, borderRadius: 2, py: 1.2, textTransform: "none", fontWeight: 600, fontSize: "0.95rem" }}
    >
      {task.status === "open" ? (desktop ? "Mark complete" : "Complete") : "Reopen Task"}
    </Button>
  );

  return (
    <LocalizationProvider dateAdapter={AdapterDayjs}>
      <Box sx={{
        pb: 10, maxWidth: embedded ? "100%" : 600, mx: "auto", width: "100%",
        '@container (min-width: 0px)': { pb: 1, maxWidth: desktop ? 'none' : 1040 },
      }}>
        {/* Header with back button and menu */}
        <Box
          sx={{ display: "flex", alignItems: desktop ? "center" : "flex-start", justifyContent: "space-between", mb: desktop ? 2 : 1, gap: desktop ? 1 : 0 }}
        >
          <DetailBackButton desktop={desktop} onClick={handleBack} label={desktop && backLabel === "Back" ? "Back to tasks" : backLabel} />
          {desktop ? completionButton : projectField}
          {isCreator && (
            <>
              <IconButton
                onClick={(e) => setMenuAnchorEl(e.currentTarget)}
                aria-label="More options"
                aria-controls={menuOpen ? "task-actions-menu" : undefined}
                aria-haspopup="true"
                aria-expanded={menuOpen ? "true" : undefined}
              >
                <MoreVertIcon />
              </IconButton>
              <Menu
                id="task-actions-menu"
                anchorEl={menuAnchorEl}
                open={menuOpen}
                onClose={() => setMenuAnchorEl(null)}
              >
                <MenuItem
                  onClick={() => {
                    setMenuAnchorEl(null);
                    setDeleteDialogOpen(true);
                  }}
                >
                  <ListItemIcon>
                    <DeleteIcon fontSize="small" color="error" />
                  </ListItemIcon>
                  <ListItemText sx={{ color: "error.main" }}>
                    Delete
                  </ListItemText>
                </MenuItem>
              </Menu>
            </>
          )}
        </Box>

        {/* Error messages */}
        {networkError && (
          <Alert
            severity="error"
            sx={{ mb: 2 }}
            onClose={() => setNetworkError(null)}
          >
            {networkError}
          </Alert>
        )}
        {storeError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {storeError}
          </Alert>
        )}

        <Box sx={desktop ? {
          display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(300px, 32%)", gap: 2.5, alignItems: "start",
        } : { display: "contents" }}>
          <Box sx={desktop ? { display: "grid", gap: 2.5, minWidth: 0 } : { display: "contents" }}>
            <Box sx={desktop ? { pt: 0.5, minWidth: 0 } : { display: "contents" }}>{taskFields}</Box>
            {!desktop && scheduleFields}
            <Box component={desktop ? "section" : "div"} aria-label={desktop ? "Subtasks" : undefined}
              sx={desktop ? {
                pt: 2, borderTop: 1, borderColor: "divider",
                "& .MuiListItem-root + .MuiListItem-root": { borderTop: 1, borderColor: "divider" },
              } : { display: "contents" }}>
              {subtaskList}
            </Box>
          </Box>
          {desktop && (
            <Box component="aside" aria-label="Task schedule" sx={{
              minWidth: 0, pl: 2.5, borderLeft: 1, borderColor: "divider", containerType: "inline-size",
            }}>
              <Typography component="h2" variant="h6" sx={{ fontWeight: 700, mb: 2 }}>Schedule</Typography>
              <Box sx={{ mb: 2 }}>{projectField}</Box>
              {scheduleFields}
              <SharingDetails creatorID={task.creatorID} projectID={projectID} />
            </Box>
          )}
        </Box>
        {!desktop && completionButton}

        {/* Delete confirmation dialog */}
        <Dialog
          open={deleteDialogOpen}
          onClose={() => setDeleteDialogOpen(false)}
          slotProps={{ paper: dialogPaperStyles }}
        >
          <Box sx={{ bgcolor: "background.paper", height: "100%" }}>
            <DialogTitle>Delete Task</DialogTitle>
            <DialogContent>
              <DialogContentText>
                Are you sure you want to delete this task? This action cannot be
                undone. All subtasks will also be removed.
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
      </Box>
    </LocalizationProvider>
  );
}
