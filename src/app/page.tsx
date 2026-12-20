import { ConversionForm } from '../features/conversions/conversion-form';
import styles from '../features/conversions/conversion-form.module.css';

export default function HomePage() {
  return (
    <main className={styles.page}>
      <h1>Uvibe</h1>
      <ConversionForm />
    </main>
  );
}
