import React from 'react';

interface FormSectionProps {
  children: React.ReactNode;
  /** Left out on a form's first step, which has nothing to go back to */
  onBack?: () => void;
  onNext: () => void;
  submitText: string;
  errorMessage: string;
  /** Work is under way, so pressing the button again must not start it twice */
  busy?: boolean;
  /** Less padding, for short single-step forms like log-in */
  compact?: boolean;
}

const FormSection: React.FC<FormSectionProps> = ({
  children,
  onBack,
  onNext,
  submitText,
  errorMessage,
  busy = false,
  compact = true,
}) => {
  // A real form, so Enter submits it and password managers recognise it.
  // noValidate because the pages check their own fields and say what's wrong.
  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!busy) onNext();
  };

  return (
    <div className="w-full flex justify-center">
      <form
        noValidate
        onSubmit={handleSubmit}
        className={`w-full max-w-4xl bg-white rounded-br-2xl rounded-bl-2xl shadow-[0_0_10px_0_white] ${
          compact ? 'px-6 pt-5 pb-6 sm:px-8 sm:pb-8' : 'p-10'
        }`}
      >
        {children}

        {/* Error Message */}
        {errorMessage && errorMessage.trim().length > 0 && (
          <div
            role="alert"
            className={`text-sm text-red-600 font-medium ${compact ? 'mt-3' : 'mt-6 ml-10'}`}
          >
            {errorMessage}
          </div>
        )}

        {/* Buttons */}
        <div className={`flex justify-end gap-4 ${compact ? 'mt-6' : 'mt-8'}`}>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              disabled={busy}
              className="px-6 py-2.5 rounded-lg border border-gray-300 text-gray-700 font-medium hover:bg-gray-100 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-gray-300 focus:ring-offset-2 disabled:opacity-50"
            >
              Back
            </button>
          )}
          <button
            type="submit"
            disabled={busy}
            className="px-6 py-2.5 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {submitText}
          </button>
        </div>
      </form>
    </div>
  );
};

export default FormSection;
