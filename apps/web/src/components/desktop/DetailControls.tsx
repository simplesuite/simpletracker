import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';

export const detailPanelSx = {
    minWidth: 0,
    p: { xs: 2, lg: 2.5 },
    borderRadius: '12px',
    border: 1,
    borderColor: 'divider',
    bgcolor: 'background.paper',
};

export function DetailBackButton({ desktop, label, onClick }: {
    desktop: boolean;
    label: string;
    onClick: () => void;
}) {
    return desktop ? (
        <Button color="inherit" onClick={onClick} aria-label={label} startIcon={<ArrowBackIcon fontSize="small" />}
            sx={{ mr: 'auto', ml: -0.75, color: 'text.secondary', whiteSpace: 'nowrap' }}>
            {label}
        </Button>
    ) : (
        <IconButton onClick={onClick} aria-label={label}><ArrowBackIcon /></IconButton>
    );
}
