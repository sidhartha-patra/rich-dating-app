package com.richdating.app

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.RoomDatabase

@Entity(tableName = "outbox")
data class OutboxMessage(
    @PrimaryKey val id: String,
    val matchId: String,
    val text: String,
)

@Dao
interface OutboxDao {
    @Query("SELECT * FROM outbox") suspend fun pending(): List<OutboxMessage>
    @Insert(onConflict = OnConflictStrategy.IGNORE) suspend fun enqueue(message: OutboxMessage)
    @Query("DELETE FROM outbox WHERE id = :id") suspend fun delivered(id: String)
}

@Database(entities = [OutboxMessage::class], version = 1, exportSchema = false)
abstract class RichDatabase : RoomDatabase() {
    abstract fun outbox(): OutboxDao
}
