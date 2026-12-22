import { Button, MobileStepper, Paper, Stack, Typography } from '@mui/material';
import type { TooltipRenderProps } from 'react-joyride';

/** One tour step as a MUI card; React Joyride places it next to the highlighted element. */
export function TourCard({ index, size, step, isLastStep, backProps, primaryProps, skipProps, tooltipProps }: TooltipRenderProps) {
  return (
    <Paper {...tooltipProps} variant="elevation" elevation={8} aria-labelledby="tour-title" sx={{ width: 360, p: 2 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography id="tour-title" variant="h6" component="h2">
          {step.title}
        </Typography>
        {!isLastStep && (
          <Button {...skipProps} size="small" color="inherit">
            Skip
          </Button>
        )}
      </Stack>
      <Typography variant="body2" sx={{ my: 1 }}>
        {step.content}
      </Typography>
      <MobileStepper
        variant="text"
        position="static"
        steps={size}
        activeStep={index}
        sx={{ p: 0, border: 0, bgcolor: 'transparent' }}
        backButton={
          <Button {...backProps} size="small" disabled={index === 0}>
            Back
          </Button>
        }
        nextButton={
          <Button {...primaryProps} size="small" variant="contained">
            {isLastStep ? 'Done' : 'Next'}
          </Button>
        }
      />
    </Paper>
  );
}
