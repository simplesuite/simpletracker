import { useCallback, useLayoutEffect, type ComponentType } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import { desktopQuery, desktopToolbarOffset } from '../../lib/useDesktopLayout';

type DetailProps = { id?: string; onBack?: () => void };

export default function CollectionLayout({ path, label, ListPage, DetailPage }: {
    path: string;
    label: string;
    ListPage: ComponentType;
    DetailPage: ComponentType<DetailProps>;
}) {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const theme = useTheme();
    const wideLayout = useMediaQuery(theme.breakpoints.up('md'), { noSsr: true });
    const closeDetail = useCallback(() => navigate(path, { replace: true }), [navigate, path]);

    useLayoutEffect(() => {
        if (wideLayout && id) window.scrollTo(0, 0);
    }, [id, wideLayout]);

    if (!wideLayout) return id ? <DetailPage key={id} /> : <ListPage />;

    return (
        <>
            {/* Keeping the list mounted preserves its filters when returning from a detail page. */}
            <Box hidden={Boolean(id)}><ListPage /></Box>
            {id && (
                <Paper component="section" aria-label={label} variant="outlined" sx={{
                    minWidth: 0, width: '100%', minHeight: 'calc(100dvh - 64px)',
                    p: { xs: 2, lg: 3 }, borderRadius: '14px', containerType: 'inline-size',
                    '& .MuiPaper-elevation4': { boxShadow: 'none', border: 1, borderColor: 'divider' },
                    [desktopQuery]: {
                        p: 0, border: 0, bgcolor: 'transparent',
                        minHeight: `calc(100dvh - ${desktopToolbarOffset} - 64px)`,
                    },
                }}>
                    <DetailPage key={id} id={id} onBack={closeDetail} />
                </Paper>
            )}
        </>
    );
}
