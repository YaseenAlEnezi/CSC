import { createContext, useContext } from 'react'

export const ToastContext = createContext(null)

/** @returns {{ success(message: string): void, error(message: string): void, info(message: string): void }} */
export const useToast = () => useContext(ToastContext)
