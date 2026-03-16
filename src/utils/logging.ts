/**
 * Logging utilities.
 *
 * This module defines a minimal logger interface and a default
 * console-based implementation suitable for the MVP.
 */

/**
 * Logger interface with the core methods used in the project.
 */
export interface Logger {
  info(message: string): void;
  error(message: string): void;
  debug?(message: string): void;
}

/**
 * Default logger implementation that delegates to `console`.
 */
export const defaultLogger: Logger = {
  info: (message: string) => console.log(message),
  error: (message: string) => console.error(message),
  debug: (message: string) => console.debug(message),
};

