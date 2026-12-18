import TextField from '@mui/material/TextField';
import type { SxProps, Theme } from '@mui/material/styles';
import { useDraftText, type DraftTextOptions } from './useDraftText';

interface DraftTextFieldProps extends DraftTextOptions {
    disabled?: boolean;
    sx?: SxProps<Theme>;
}

/** Multiline inline text field for checklist rows. See `useDraftText`. */
export function DraftTextField({ disabled, sx, maxLength = 255, ...options }: DraftTextFieldProps) {
    const draft = useDraftText<HTMLTextAreaElement | HTMLInputElement>({ ...options, maxLength });
    return (
        <TextField
            variant="standard"
            fullWidth
            multiline
            inputRef={draft.inputRef}
            value={draft.value}
            onFocus={draft.onFocus}
            onChange={draft.onChange}
            onBlur={draft.onBlur}
            onKeyDown={draft.onKeyDown}
            disabled={disabled}
            slotProps={{ htmlInput: { maxLength } }}
            sx={sx}
        />
    );
}
