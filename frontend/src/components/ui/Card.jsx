export default function Card({ className = '', as: Tag = 'div', ...props }) {
  return <Tag className={`surface p-5 sm:p-6 ${className}`} {...props} />;
}

export function Panel({ className = '', ...props }) {
  return <div className={`surface-flat p-4 ${className}`} {...props} />;
}
