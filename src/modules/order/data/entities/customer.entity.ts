import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * 注意：Entity 文件严禁反向 import Repository（防止装饰器加载阶段产生循环依赖导致 undefined）
 */
@Entity('t_customer')
export class CustomerEntity {
  @PrimaryGeneratedColumn({ name: 'id' })
  id: number;

  @Column({ name: 'name' })
  name: string;
}
