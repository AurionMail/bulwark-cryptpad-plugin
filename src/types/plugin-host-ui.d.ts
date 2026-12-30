declare module '@plugin-host/ui' {
  import type { ComponentType, ReactNode, FocusEvent } from 'react';

  export type Tone = 'info' | 'success' | 'warning' | 'danger' | 'muted';
  export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
  export type Align = 'start' | 'center' | 'end';

  export interface DialogButton {
    id: string;
    label: string;
    variant?: ButtonVariant;
    disabled?: boolean;
    busy?: boolean;
  }

  export interface BreadcrumbItem {
    id: string;
    label: string;
  }

  export interface ListColumn {
    label: string;
    align?: Align;
    hideNarrow?: boolean;
  }

  export interface SlotProps {
    deviceType?: 'desktop' | 'mobile' | 'tablet' | string;
    [key: string]: unknown;
  }

  export interface AlertProps {
    tone?: Tone;
    icon?: string;
    children?: ReactNode;
  }

  export interface BreadcrumbsProps {
    items: BreadcrumbItem[];
    onSelect?: (id: string) => void;
    label?: string;
  }

  export interface ButtonProps {
    icon?: string;
    size?: 'sm' | 'md' | 'lg';
    variant?: ButtonVariant;
    disabled?: boolean;
    busy?: boolean;
    onClick?: () => void;
    children?: ReactNode;
  }

  export interface DialogButtonsProps {
    buttons: DialogButton[];
    onClick?: (id: string) => void;
  }

  export interface EmptyStateProps {
    icon?: string;
    compact?: boolean;
    title: string;
    description?: string;
    actions?: ReactNode;
  }

  export interface ErrorStateProps {
    icon?: string;
    compact?: boolean;
    title: string;
    description?: string;
    actions?: ReactNode;
    onRetry?: () => void;
    retryLabel?: string;
  }

  export interface FieldProps {
    label: string;
    hint?: string;
    children?: ReactNode;
  }

  export interface InputProps {
    value?: string;
    readOnly?: boolean;
    placeholder?: string;
    onChange?: (value: string) => void;
    onFocus?: (event: FocusEvent<HTMLInputElement>) => void;
  }

  export interface ListProps {
    label?: string;
    columns?: ListColumn[];
    children?: ReactNode;
  }

  export interface ListRowProps {
    title: string;
    subtitle?: ReactNode;
    fileName?: string;
    folder?: boolean;
    meta?: Array<string | undefined>;
    selected?: boolean;
    disabled?: boolean;
    checked?: boolean;
    actions?: ReactNode;
    onCheck?: () => void;
    onClick?: () => void;
  }

  export interface PageProps {
    flush?: boolean;
    children?: ReactNode;
  }

  export interface ProgressBarProps {
    value: number | null;
    label?: string;
  }

  export interface RowProps {
    gap?: number;
    justify?: 'start' | 'center' | 'end' | 'between';
    wrap?: boolean;
    children?: ReactNode;
  }

  export interface RowActionProps {
    icon: string;
    label: string;
    danger?: boolean;
    onClick?: () => void;
  }

  export interface SearchInputProps {
    value: string;
    placeholder?: string;
    label?: string;
    onChange?: (value: string) => void;
  }

  export interface SettingRowProps {
    label: string;
    description?: string;
    children?: ReactNode;
  }

  export interface SkeletonProps {
    lines?: number;
    label?: string;
  }

  export interface SpinnerProps {
    label?: string;
  }

  export interface StackProps {
    gap?: number;
    children?: ReactNode;
  }

  export interface TextProps {
    weight?: 'normal' | 'medium' | 'semibold' | 'bold';
    tone?: Tone;
    size?: 'xs' | 'sm' | 'md' | 'lg';
    truncate?: boolean;
    children?: ReactNode;
  }

  export interface ToolbarProps {
    children?: ReactNode;
  }

  export interface ToolbarButtonProps {
    icon?: string;
    label: string;
    compact?: boolean;
    active?: boolean;
    disabled?: boolean;
    busy?: boolean;
    onClick?: () => void;
  }

  export interface ToolbarSpacerProps {}

  export const Alert: ComponentType<AlertProps>;
  export const Breadcrumbs: ComponentType<BreadcrumbsProps>;
  export const Button: ComponentType<ButtonProps>;
  export const DialogButtons: ComponentType<DialogButtonsProps>;
  export const EmptyState: ComponentType<EmptyStateProps>;
  export const ErrorState: ComponentType<ErrorStateProps>;
  export const Field: ComponentType<FieldProps>;
  export const Input: ComponentType<InputProps>;
  export const List: ComponentType<ListProps>;
  export const ListRow: ComponentType<ListRowProps>;
  export const Page: ComponentType<PageProps>;
  export const ProgressBar: ComponentType<ProgressBarProps>;
  export const Row: ComponentType<RowProps>;
  export const RowAction: ComponentType<RowActionProps>;
  export const SearchInput: ComponentType<SearchInputProps>;
  export const SettingRow: ComponentType<SettingRowProps>;
  export const Skeleton: ComponentType<SkeletonProps>;
  export const Spinner: ComponentType<SpinnerProps>;
  export const Stack: ComponentType<StackProps>;
  export const Text: ComponentType<TextProps>;
  export const Toolbar: ComponentType<ToolbarProps>;
  export const ToolbarButton: ComponentType<ToolbarButtonProps>;
  export const ToolbarSpacer: ComponentType<ToolbarSpacerProps>;
  export const Icon: ComponentType<any>

  export function useSlotProps(): SlotProps | undefined;
}