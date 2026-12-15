import type { ReactNode } from 'react';
import AddIcon from '@mui/icons-material/Add';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { SxProps, Theme } from '@mui/material/styles';
import { desktopQuery } from '../../lib/useDesktopLayout';

export const collectionSx = {
    maxWidth: 600, mx: 'auto',
    [desktopQuery]: { maxWidth: 'none', minWidth: 0 },
} satisfies SxProps<Theme>;

export const desktopSearchSx = {
    [desktopQuery]: { maxWidth: 440, '& .MuiOutlinedInput-root': { bgcolor: 'background.paper', borderRadius: '10px' } },
};

export const cardGridSx = {
    display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))',
};

export const desktopCardSx = {
    [desktopQuery]: {
        display: 'block', textDecoration: 'none', borderRadius: '12px',
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
    },
};

export function DesktopCollectionBar({ summary, search, action }: {
    summary?: string;
    search?: ReactNode;
    action: ReactNode;
}) {
    return (
        <Box sx={{
            display: 'none', [desktopQuery]: { display: 'flex' }, alignItems: 'center',
            flexWrap: 'wrap', gap: 1.5, mb: 2.5,
        }}>
            {search && <Box sx={{ flex: '1 1 150px', maxWidth: 440, minWidth: 0 }}>{search}</Box>}
            {summary && <Typography variant="body2" color="text.secondary">{summary}</Typography>}
            <Box sx={{ ml: 'auto' }}>
                {action}
            </Box>
        </Box>
    );
}

export function CreateButton({ label, onClick, disabled }: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
}) {
    return (
        <Button variant="contained" disableElevation disabled={disabled} onClick={onClick} startIcon={<AddIcon />}
            sx={{ color: '#18140c', whiteSpace: 'nowrap', minHeight: 40, px: 1.75 }}>
            {label}
        </Button>
    );
}

export function DesktopEmptyState({ icon, title, description, flat = false }: {
    icon: ReactNode;
    title: string;
    description?: string;
    flat?: boolean;
}) {
    return (
        <Box sx={{
            display: 'none', [desktopQuery]: { display: 'grid' }, justifyItems: 'center', textAlign: 'center',
            gap: 0.75, p: 5,
            ...(flat ? { borderTop: 1, borderColor: 'divider' } : {
                border: 1, borderColor: 'divider', borderRadius: '14px', bgcolor: 'background.paper',
            }),
        }}>
            <Box sx={{
                width: 44, height: 44, display: 'grid', placeItems: 'center', borderRadius: '12px',
                bgcolor: 'action.selected', color: 'text.secondary', mb: 0.5,
            }}>{icon}</Box>
            <Typography component="h2" variant="subtitle1" sx={{ fontWeight: 700 }}>{title}</Typography>
            {description && <Typography variant="body2" color="text.secondary">{description}</Typography>}
        </Box>
    );
}
