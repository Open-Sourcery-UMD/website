'use client';

import { FocusEvent, MouseEvent, ReactNode, useRef, useState } from 'react';
import Link from 'next/link';
import { useEscapeKey } from '@hooks/useEscapeKey';

interface NavDropdownProps {
  /** What the menu is called, for screen readers */
  label: string;
  items: { name: string; link: string }[];
  className?: string;
  children: ReactNode;
}

export default function NavDropdown({ label, items, className = '', children }: NavDropdownProps) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEscapeKey(open, () => {
    // Closing takes the focused link away with it, and the next Tab would
    // start again from the top of the page
    if (menuRef.current?.contains(document.activeElement)) buttonRef.current?.focus();
    setOpen(false);
  });

  // A click made with the keyboard has no click count. With a pointer the
  // menu is already open from hovering, and toggling would shut it.
  const handleClick = (event: MouseEvent) =>
    setOpen((current) => (event.detail === 0 ? !current : true));

  const handleBlur = (event: FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  };

  return (
    // Hover lives on the wrapper so the pointer can travel from the button to
    // the menu without passing through dead space
    <div
      className="relative flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onBlur={handleBlur}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={handleClick}
        className={className}
      >
        {children}
      </button>

      {open && (
        // Padding, not margin: a gap would end the hover on the way down
        <div ref={menuRef} className="absolute right-0 top-full z-50 w-48 pt-3">
          <ul className="surface rounded-xl py-2 animate-rise">
            {items.map((item) => (
              <li key={item.link}>
                <Link
                  href={item.link}
                  onClick={() => setOpen(false)}
                  className="block px-4 py-2 text-sm text-graphite-soft hover:text-graphite hover:bg-azure/5 transition-colors"
                >
                  {item.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
